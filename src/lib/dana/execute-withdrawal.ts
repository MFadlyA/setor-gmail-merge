import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { checkRateLimitPersistent } from "@/lib/security/rate-limiter";
import {
  sanitizeInputText,
  validateEWalletNumber,
  validateWithdrawalAmount,
  sanitizeErrorMessage,
  MAX_WITHDRAWALS_PER_DAY,
  MAX_INSTANT_WITHDRAWAL,
} from "@/lib/security";

const AUTO_DISBURSE_DAILY_CAP_IDR = 10_000;
const AUTO_DISBURSE_GLOBAL_HOURLY_CAP_IDR = 250_000;
const USER_WITHDRAWAL_COOLDOWN_SECONDS = 15;
import { isDanaConfigured } from "@/lib/dana/client";
import {
  AUTO_DISBURSE_MAX_AMOUNT,
  checkMdaBalance,
  disburseToDana,
  generateDeterministicWithdrawalRefNo,
  inquireDanaAccount,
} from "@/lib/dana/disbursement";
import { atomicRefundWithdrawal } from "@/lib/dana/refund";
import { applyWalletDeltaAtomic } from "@/lib/wallet/atomic";
import { runInBackground, sendAdminMessage } from "@/lib/telegram-bot/api";
import { escapeHtml, formatRupiah } from "@/lib/telegram-bot/format";
import { notifyUserWithdrawalResult } from "@/lib/telegram-bot/user-notify";
import { notifyAdminWithdrawalIssue } from "@/lib/telegram-bot/admin";
import { notifyHighValueNewDanaAnomaly } from "@/lib/telegram-bot/anomalies";

export interface ExecuteUserWithdrawalParams {
  userId: string;
  userEmail?: string | null;
  bannedUntil?: string | null;
  method: unknown;
  accountNumber: unknown;
  amount: unknown;
  clientIp: string;
  country?: string | null;
  userAgent?: string | null;
}

export interface ExecuteUserWithdrawalResult {
  status: number;
  payload: Record<string, any>;
}

async function safeUpdateWithdrawal(
  id: string,
  payload: Record<string, unknown>,
  expectedPrevStatus?: string
): Promise<boolean> {
  let q = supabaseAdmin.from("withdrawals").update(payload).eq("id", id);
  if (expectedPrevStatus !== undefined) {
    q = q.eq("status", expectedPrevStatus);
  }
  let { data, error } = await q.select("id");

  if (error && /dana_/i.test(error.message || "")) {
    console.warn(
      "[SUPABASE_MIGRATION_MISSING] Kolom dana_* belum ada di tabel withdrawals. Jalankan migrasi SQL DANA di Supabase."
    );
    const fallbackPayload = { ...payload };
    delete fallbackPayload.dana_partner_reference_no;
    delete fallbackPayload.dana_reference_no;
    delete fallbackPayload.dana_response_code;
    delete fallbackPayload.dana_response_message;
    delete fallbackPayload.dana_checked_at;

    let retryQ = supabaseAdmin.from("withdrawals").update(fallbackPayload).eq("id", id);
    if (expectedPrevStatus !== undefined) {
      retryQ = retryQ.eq("status", expectedPrevStatus);
    }
    const retry = await retryQ.select("id");
    data = retry.data;
    error = retry.error;
  }

  return Boolean(!error && data && data.length > 0);
}

/**
 * Core server-side withdrawal execution shared identically between:
 * - Web (`POST /api/user/withdrawals`)
 * - Telegram Bot (`/wd` two-tap confirmation)
 * Preserves 100% of existing DANA thresholds, inquiry, atomic deduction, and refund behavior.
 */
export async function executeUserWithdrawal(
  params: ExecuteUserWithdrawalParams
): Promise<ExecuteUserWithdrawalResult> {
  const {
    userId,
    userEmail,
    bannedUntil,
    method,
    accountNumber,
    amount,
    clientIp,
    country = null,
    userAgent = null,
  } = params;

  if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
    return {
      status: 403,
      payload: {
        success: false,
        error: "Akun Anda sedang diblokir dari melakukan penarikan.",
      },
    };
  }

  // Always verify authoritative ban status from Supabase Auth (never rely solely on caller params)
  const { data: authLookup, error: authLookupErr } =
    await supabaseAdmin.auth.admin.getUserById(userId);
  if (authLookupErr || !authLookup?.user) {
    return {
      status: 403,
      payload: {
        success: false,
        error: "Status akun tidak dapat diverifikasi. Penarikan dibatalkan demi keamanan.",
      },
    };
  }
  const authoritativeBannedUntil = authLookup.user.banned_until;
  if (
    authoritativeBannedUntil &&
    new Date(authoritativeBannedUntil).getTime() > Date.now()
  ) {
    return {
      status: 403,
      payload: {
        success: false,
        error: "Akun Anda sedang diblokir dari melakukan penarikan.",
      },
    };
  }

  // Per-userId persistent rate limit (shared across Web & Telegram Bot callers and Worker isolates)
  const userRate = await checkRateLimitPersistent(
    userId,
    { maxRequests: 5, windowMs: 60_000 },
    "user_withdrawal_uid"
  );
  if (!userRate.success) {
    return {
      status: 429,
      payload: {
        success: false,
        error: "Terlalu banyak percobaan penarikan untuk akun ini. Silakan tunggu sebentar.",
      },
    };
  }

  const cleanMethod = sanitizeInputText(method, 20).toUpperCase();
  if (cleanMethod !== "DANA") {
    return {
      status: 400,
      payload: {
        success: false,
        error: "Saat ini penarikan saldo hanya mendukung metode DANA.",
      },
    };
  }

  const phoneCheck = validateEWalletNumber(accountNumber);
  if (!phoneCheck.valid) {
    return {
      status: 400,
      payload: {
        success: false,
        error: phoneCheck.error || "Nomor DANA tidak valid.",
      },
    };
  }

  let authoritativeMinWithdrawal = 5000;
  let hasCmsMinWithdrawal = false;
  let authoritativeMaxWithdrawalsPerDay = MAX_WITHDRAWALS_PER_DAY;
  let authoritativeTax = 0;

  const { data: cfgRow } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", "site_config")
    .maybeSingle();

  if (cfgRow?.value) {
    try {
      const parsed = typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
      if (parsed?.is_maintenance_mode) {
        return {
          status: 503,
          payload: {
            success: false,
            error: parsed.maintenance_message || "Platform sedang dalam pemeliharaan sistem.",
          },
        };
      }
      if (parsed?.is_withdrawal_active === false || parsed?.is_dana_active === false) {
        return {
          status: 403,
          payload: {
            success: false,
            error: "Layanan penarikan saldo DANA sedang dinonaktifkan sementara oleh Admin.",
          },
        };
      }

      if (
        Number.isFinite(Number(parsed?.min_withdrawal)) &&
        Number(parsed.min_withdrawal) >= 1000
      ) {
        authoritativeMinWithdrawal = Math.floor(Number(parsed.min_withdrawal));
        hasCmsMinWithdrawal = true;
      }

      if (
        Number.isFinite(Number(parsed?.max_withdrawals_per_day)) &&
        Number(parsed.max_withdrawals_per_day) >= 1
      ) {
        authoritativeMaxWithdrawalsPerDay = Math.min(
          50,
          Math.max(1, Math.floor(Number(parsed.max_withdrawals_per_day)))
        );
      }

      authoritativeTax =
        parsed?.tax_dana_active === false
          ? 0
          : Math.max(0, Math.floor(Number(parsed?.tax_dana) || 0));
    } catch {
      // fallback defaults
    }
  }

  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const wibToday = new Date(Date.now() + wibOffsetMs);
  wibToday.setUTCHours(0, 0, 0, 0);
  const startOfWibDayIso = new Date(wibToday.getTime() - wibOffsetMs).toISOString();

  const { count: dailyCount } = await supabaseAdmin
    .from("withdrawals")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", startOfWibDayIso)
    .not("status", "in", '("rejected","failed")');

  if (typeof dailyCount === "number" && dailyCount >= authoritativeMaxWithdrawalsPerDay) {
    return {
      status: 429,
      payload: {
        success: false,
        error:
          "Batas frekuensi penarikan harian untuk akun Anda telah tercapai demi keamanan. Silakan coba kembali besok.",
      },
    };
  }

  const { data: currentWallet, error: walletFetchErr } = await supabaseAdmin
    .from("wallets")
    .select("balance, total_withdrawn, minimum_withdrawal")
    .eq("user_id", userId)
    .maybeSingle();

  if (walletFetchErr || !currentWallet) {
    return {
      status: 404,
      payload: {
        success: false,
        error: "Data dompet tidak ditemukan atau sistem sedang sibuk.",
      },
    };
  }

  const effectiveMin = hasCmsMinWithdrawal
    ? authoritativeMinWithdrawal
    : Math.max(1000, Number(currentWallet.minimum_withdrawal) || authoritativeMinWithdrawal);

  const currentBalance = Number(currentWallet.balance) || 0;
  const amountVal = validateWithdrawalAmount(amount, currentBalance, effectiveMin);
  if (!amountVal.valid) {
    return {
      status: 400,
      payload: { success: false, error: amountVal.error },
    };
  }

  const requestedAmount = amountVal.cleanAmount;

  if (requestedAmount < effectiveMin) {
    return {
      status: 400,
      payload: {
        success: false,
        error: `Minimal penarikan saldo adalah Rp${effectiveMin.toLocaleString("id-ID")}.`,
      },
    };
  }

  if (requestedAmount > MAX_INSTANT_WITHDRAWAL) {
    return {
      status: 400,
      payload: {
        success: false,
        error: `Batas maksimal penarikan instan adalah Rp${MAX_INSTANT_WITHDRAWAL.toLocaleString("id-ID")}.`,
      },
    };
  }

  if (requestedAmount <= authoritativeTax) {
    return {
      status: 400,
      payload: {
        success: false,
        error: "Nominal penarikan harus lebih besar dari biaya admin e-wallet.",
      },
    };
  }

  const cleanNet = Math.max(0, requestedAmount - authoritativeTax);

  if (!isDanaConfigured()) {
    return {
      status: 503,
      payload: {
        success: false,
        error: "Integrasi pencairan DANA belum aktif di server. Silakan coba beberapa saat lagi.",
      },
    };
  }

  const inquiry = await inquireDanaAccount({
    phoneNumber: phoneCheck.cleaned,
    amountIdr: cleanNet,
  });

  if (!inquiry.ok) {
    return {
      status: 400,
      payload: {
        success: false,
        code: inquiry.responseCode,
        error: inquiry.friendlyError || "Nomor DANA tidak ditemukan atau tidak aktif.",
      },
    };
  }

  if (inquiry.maxAmountIdr > 0 && cleanNet > inquiry.maxAmountIdr) {
    return {
      status: 400,
      payload: {
        success: false,
        code: "EXCEEDS_MAX_AMOUNT",
        error: `Nominal penarikan melebihi sisa batas saldo akun DANA tujuan (maksimal Rp${inquiry.maxAmountIdr.toLocaleString("id-ID")}).`,
      },
    };
  }

  const verifiedCustomerName = sanitizeInputText(inquiry.customerName || "Pengguna DANA", 120);

  // Cheap pre-check for Bagian 4 anomaly: >Rp100.000 to a brand-new DANA number for this user
  let isFirstTimeHighValueDana = false;
  if (requestedAmount > 100_000) {
    const { count: priorPhoneCount } = await supabaseAdmin
      .from("withdrawals")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("account_number", phoneCheck.cleaned);
    isFirstTimeHighValueDana = (priorPhoneCount ?? 0) === 0;
  }

  // Path 1: Single-transaction DB atomic reserve (advisory lock per user & destination DANA,
  // cooldown, daily count, cumulative auto-disburse cap, CAS debit, and withdrawal insert).
  let wdId = "";
  let isAutoDisburseEligible = requestedAmount <= AUTO_DISBURSE_MAX_AMOUNT;

  const { data: reserveRows, error: reserveErr } = await supabaseAdmin.rpc(
    "reserve_withdrawal_atomic",
    {
      p_user_id: userId,
      p_amount: requestedAmount,
      p_tax_fee: authoritativeTax,
      p_net_amount: cleanNet,
      p_expected_balance: currentBalance,
      p_method: "DANA",
      p_account_number: phoneCheck.cleaned,
      p_account_name: verifiedCustomerName,
      p_start_of_wib_day: startOfWibDayIso,
      p_max_per_day: authoritativeMaxWithdrawalsPerDay,
      p_auto_max_single: AUTO_DISBURSE_MAX_AMOUNT,
      p_auto_daily_cap: AUTO_DISBURSE_DAILY_CAP_IDR,
      p_cooldown_seconds: USER_WITHDRAWAL_COOLDOWN_SECONDS,
    }
  );

  if (!reserveErr && Array.isArray(reserveRows) && reserveRows.length > 0) {
    const resRow = reserveRows[0] as {
      ok?: boolean;
      withdrawal_id?: string | null;
      auto_disburse_eligible?: boolean;
      error_code?: string | null;
    };

    if (!resRow.ok || !resRow.withdrawal_id) {
      const code = String(resRow.error_code || "");
      if (code === "COOLDOWN" || code === "IN_FLIGHT") {
        return {
          status: 429,
          payload: {
            success: false,
            error:
              code === "IN_FLIGHT"
                ? "Penarikan sebelumnya sedang diproses oleh DANA. Tunggu hingga selesai sebelum mengajukan lagi."
                : `Mohon tunggu ${USER_WITHDRAWAL_COOLDOWN_SECONDS} detik sebelum mengajukan penarikan berikutnya.`,
          },
        };
      }
      if (code === "DAILY_LIMIT") {
        return {
          status: 429,
          payload: {
            success: false,
            error:
              "Batas frekuensi penarikan harian untuk akun Anda telah tercapai demi keamanan. Silakan coba kembali besok.",
          },
        };
      }
      return {
        status: 409,
        payload: {
          success: false,
          error: "Penarikan gagal: Terjadi perubahan saldo bersamaan atau saldo tidak mencukupi.",
        },
      };
    }

    wdId = String(resRow.withdrawal_id);
    isAutoDisburseEligible = Boolean(resRow.auto_disburse_eligible);
  } else {
    // Path 2: Fallback when `reserve_withdrawal_atomic` migration has not yet been applied.
    // Re-check cooldown, daily frequency, and cumulative auto-disburse caps AFTER slow inquiry.
    const cooldownSinceIso = new Date(
      Date.now() - USER_WITHDRAWAL_COOLDOWN_SECONDS * 1000
    ).toISOString();
    const inflightSinceIso = new Date(Date.now() - 120_000).toISOString();

    const [recentRes, inflightRes, userTodayRes, destTodayRes] = await Promise.all([
      supabaseAdmin
        .from("withdrawals")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", cooldownSinceIso)
        .not("status", "in", '("rejected","failed")'),
      supabaseAdmin
        .from("withdrawals")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("status", ["processing", "pending"])
        .in("dana_response_code", ["DISBURSING", "ADMIN_DISBURSING"])
        .gte("updated_at", inflightSinceIso),
      supabaseAdmin
        .from("withdrawals")
        .select("amount")
        .eq("user_id", userId)
        .gte("created_at", startOfWibDayIso)
        .not("status", "in", '("rejected","failed")'),
      supabaseAdmin
        .from("withdrawals")
        .select("amount")
        .eq("account_number", phoneCheck.cleaned)
        .gte("created_at", startOfWibDayIso)
        .not("status", "in", '("rejected","failed")'),
    ]);

    if ((recentRes.count ?? 0) > 0) {
      return {
        status: 429,
        payload: {
          success: false,
          error: `Mohon tunggu ${USER_WITHDRAWAL_COOLDOWN_SECONDS} detik sebelum mengajukan penarikan berikutnya.`,
        },
      };
    }

    if ((inflightRes.count ?? 0) > 0) {
      return {
        status: 429,
        payload: {
          success: false,
          error:
            "Penarikan sebelumnya sedang diproses oleh DANA. Tunggu hingga selesai sebelum mengajukan lagi.",
        },
      };
    }

    const userTodayRows = Array.isArray(userTodayRes.data) ? userTodayRes.data : [];
    if (userTodayRows.length >= authoritativeMaxWithdrawalsPerDay) {
      return {
        status: 429,
        payload: {
          success: false,
          error:
            "Batas frekuensi penarikan harian untuk akun Anda telah tercapai demi keamanan. Silakan coba kembali besok.",
        },
      };
    }

    const userTodaySum = userTodayRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const destTodaySum = (Array.isArray(destTodayRes.data) ? destTodayRes.data : []).reduce(
      (acc, r) => acc + (Number(r.amount) || 0),
      0
    );

    isAutoDisburseEligible =
      requestedAmount <= AUTO_DISBURSE_MAX_AMOUNT &&
      userTodaySum + requestedAmount <= AUTO_DISBURSE_DAILY_CAP_IDR &&
      destTodaySum + requestedAmount <= AUTO_DISBURSE_DAILY_CAP_IDR;

    const currentWithdrawn = Number(currentWallet.total_withdrawn) || 0;
    const newBalance = currentBalance - requestedAmount;
    const newTotalWithdrawn = currentWithdrawn + requestedAmount;
    const nowIso = new Date().toISOString();

    const { data: updatedWallet, error: updateErr } = await supabaseAdmin
      .from("wallets")
      .update({
        balance: newBalance,
        total_withdrawn: newTotalWithdrawn,
        updated_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("balance", currentBalance)
      .gte("balance", requestedAmount)
      .select("balance");

    if (updateErr || !updatedWallet || updatedWallet.length === 0) {
      return {
        status: 409,
        payload: {
          success: false,
          error: "Penarikan gagal: Terjadi perubahan saldo bersamaan atau saldo tidak mencukupi.",
        },
      };
    }

    const initialInsertPayload: Record<string, unknown> = {
      user_id: userId,
      amount: requestedAmount,
      tax_fee: authoritativeTax,
      net_amount: cleanNet,
      method: "DANA",
      account_number: phoneCheck.cleaned,
      account_name: verifiedCustomerName,
      status: "processing",
      dana_response_code: isAutoDisburseEligible ? "INQUIRY_OK" : "WAIT_ADMIN_APPROVAL",
      dana_response_message: isAutoDisburseEligible
        ? "Memproses pencairan otomatis DANA"
        : requestedAmount > AUTO_DISBURSE_MAX_AMOUNT
          ? `Nominal di atas Rp${AUTO_DISBURSE_MAX_AMOUNT.toLocaleString("id-ID")} menunggu persetujuan Admin`
          : "Akumulasi penarikan otomatis harian mencapai batas; dialihkan ke persetujuan Admin",
    };

    let { data: withdrawalData, error: withdrawalErr } = await supabaseAdmin
      .from("withdrawals")
      .insert(initialInsertPayload)
      .select("id")
      .single();

    if (withdrawalErr && /dana_/i.test(withdrawalErr.message || "")) {
      const legacyPayload = {
        user_id: userId,
        amount: requestedAmount,
        tax_fee: authoritativeTax,
        net_amount: cleanNet,
        method: "DANA",
        account_number: phoneCheck.cleaned,
        account_name: verifiedCustomerName,
        status: "processing",
      };
      const retry = await supabaseAdmin
        .from("withdrawals")
        .insert(legacyPayload)
        .select("id")
        .single();
      withdrawalData = retry.data;
      withdrawalErr = retry.error;
    }

    if (withdrawalErr || !withdrawalData) {
      const rollbackRes = await applyWalletDeltaAtomic({
        userId,
        balanceDelta: requestedAmount,
        withdrawnDelta: -requestedAmount,
      });

      if (!rollbackRes.ok) {
        console.error("[WITHDRAWAL_ROLLBACK_FAILED]", {
          userId,
          requestedAmount,
          insertError: withdrawalErr?.message || "unknown",
        });
        runInBackground(() =>
          sendAdminMessage(
            `🚨 <b>CRITICAL: Rollback Saldo Gagal Usai Insert WD Gagal</b>\n` +
            `• User ID: <code>${escapeHtml(userId)}</code>\n` +
            `• Nominal terpotong: <b>${formatRupiah(requestedAmount)}</b>\n` +
            `Perlu verifikasi &amp; pengembalian saldo manual.`
          )
        );
      }

      return {
        status: 500,
        payload: {
          success: false,
          error: sanitizeErrorMessage(withdrawalErr, "Gagal mencatat transaksi penarikan."),
        },
      };
    }

    wdId = withdrawalData.id;
  }

  if (isFirstTimeHighValueDana) {
    notifyHighValueNewDanaAnomaly({
      userId,
      userEmail,
      withdrawalId: wdId,
      phoneNumber: phoneCheck.cleaned,
      amount: requestedAmount,
    });
  }

  if (!isAutoDisburseEligible) {
    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });

    await logAuditEvent({
      event: "WITHDRAWAL_STATUS_CHANGE",
      severity: "INFO",
      actorId: userId,
      actorEmail: userEmail || null,
      targetId: wdId,
      ip: clientIp,
      country,
      userAgent,
      details: {
        action: "USER_REQUEST_WITHDRAWAL_QUEUE_ADMIN",
        amount: requestedAmount,
        netAmount: cleanNet,
        accountNumber: phoneCheck.cleaned,
        customerName: verifiedCustomerName,
      },
    });

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        requiresAdminApproval: true,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  // Global platform auto-disburse circuit breaker (limits blast radius of multi-account/Sybil drain)
  const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data: recentGlobalAutoRows, error: globalAutoErr } = await supabaseAdmin
    .from("withdrawals")
    .select("amount")
    .gte("created_at", oneHourAgoIso)
    .lte("amount", AUTO_DISBURSE_MAX_AMOUNT)
    .in("status", ["success", "processing"])
    .neq("id", wdId);

  const globalHourlyAutoSum = globalAutoErr
    ? AUTO_DISBURSE_GLOBAL_HOURLY_CAP_IDR // fail-safe to manual queue if query fails
    : (Array.isArray(recentGlobalAutoRows) ? recentGlobalAutoRows : []).reduce(
        (acc, r) => acc + (Number(r.amount) || 0),
        0
      );

  if (globalHourlyAutoSum + requestedAmount > AUTO_DISBURSE_GLOBAL_HOURLY_CAP_IDR) {
    const updatedBreaker = await safeUpdateWithdrawal(
      wdId,
      {
        dana_response_code: "CIRCUIT_BREAKER",
        dana_response_message:
          "Batas pencairan otomatis global per jam tercapai; dialihkan ke antrean persetujuan Admin",
        updated_at: new Date().toISOString(),
      },
      "processing"
    );
    if (!updatedBreaker) {
      console.warn("[AUTO_DISBURSE_CIRCUIT_BREAKER_UPDATE_FAILED]", { withdrawalId: wdId });
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });

    await logAuditEvent({
      event: "WITHDRAWAL_STATUS_CHANGE",
      severity: "WARNING",
      actorId: userId,
      actorEmail: userEmail || null,
      targetId: wdId,
      ip: clientIp,
      country,
      userAgent,
      details: {
        action: "GLOBAL_AUTO_DISBURSE_CIRCUIT_BREAKER",
        amount: requestedAmount,
        globalHourlyAutoSum,
        globalHourlyCap: AUTO_DISBURSE_GLOBAL_HOURLY_CAP_IDR,
      },
    });

    runInBackground(() =>
      sendAdminMessage(
        `🚨 <b>CIRCUIT BREAKER AUTO-DISBURSE AKTIF</b>\n` +
          `• Volume auto-disburse 1 jam terakhir: <b>${formatRupiah(globalHourlyAutoSum)}</b> (batas ${formatRupiah(AUTO_DISBURSE_GLOBAL_HOURLY_CAP_IDR)})\n` +
          `• WD #<code>${escapeHtml(wdId.slice(0, 8))}</code> (${formatRupiah(requestedAmount)}) otomatis dialihkan ke antrean ACC Admin.\n` +
          `Periksa anomali penarikan di panel Admin.`
      )
    );

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        requiresAdminApproval: true,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  const mdaCheck = await checkMdaBalance();
  if (mdaCheck.ok && typeof mdaCheck.balanceIdr === "number" && mdaCheck.balanceIdr < cleanNet) {
    const updatedMdaPrecheck = await safeUpdateWithdrawal(
      wdId,
      {
        dana_response_code: "MDA_INSUFFICIENT",
        dana_response_message: "Saldo MDA di bawah nominal penarikan; dialihkan ke antrean Admin",
        updated_at: new Date().toISOString(),
      },
      "processing"
    );
    if (!updatedMdaPrecheck) {
      console.warn("[AUTO_DISBURSE_MDA_PRECHECK_UPDATE_FAILED]", { withdrawalId: wdId });
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        requiresAdminApproval: true,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  const partnerRefNo = generateDeterministicWithdrawalRefNo(wdId, 1);
  const markedDisbursing = await safeUpdateWithdrawal(
    wdId,
    {
      dana_partner_reference_no: partnerRefNo,
      dana_response_code: "DISBURSING",
      updated_at: new Date().toISOString(),
    },
    "processing"
  );

  if (!markedDisbursing) {
    console.error("[AUTO_DISBURSE_CLAIM_FAILED]", { withdrawalId: wdId, partnerRefNo });
    runInBackground(() =>
      sendAdminMessage(
        `🚨 <b>CRITICAL: Gagal Menyimpan Referensi Sebelum Auto-Disburse</b>\n` +
        `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
        `• Nominal: <b>${formatRupiah(requestedAmount)}</b>\n` +
        `Pencairan otomatis dibatalkan &amp; ditahan di antrean Admin demi keamanan.`
      )
    );
    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });
    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        requiresAdminApproval: true,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  const disburseRes = await disburseToDana({
    partnerReferenceNo: partnerRefNo,
    phoneNumber: phoneCheck.cleaned,
    amountIdr: cleanNet,
    sessionId: inquiry.sessionId,
    notes: `WD Setor Gmail #${wdId.slice(0, 8)}`,
  });

  const finishIso = new Date().toISOString();

  if (disburseRes.outcome === "SUCCESS") {
    const updatedSuccess = await safeUpdateWithdrawal(
      wdId,
      {
        status: "success",
        processed_at: finishIso,
        updated_at: finishIso,
        dana_partner_reference_no: partnerRefNo,
        dana_reference_no: disburseRes.referenceNo || null,
        dana_response_code: disburseRes.responseCode,
        dana_response_message: disburseRes.responseMessage,
        dana_checked_at: finishIso,
        admin_note: disburseRes.inconsistentFlag
          ? "Cair otomatis (4043818 Inconsistent Request — verifikasi di portal DANA)"
          : "Cair otomatis via DANA Disbursement",
      },
      "processing"
    );

    if (!updatedSuccess) {
      console.error("[AUTO_DISBURSE_SUCCESS_DB_UPDATE_FAILED]", {
        withdrawalId: wdId,
        partnerRefNo,
        referenceNo: disburseRes.referenceNo,
      });
      runInBackground(() =>
        sendAdminMessage(
          `🚨 <b>CRITICAL: Auto-Disburse DANA Sukses Tetapi Update DB Gagal</b>\n` +
          `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
          `• Nominal: <b>${formatRupiah(requestedAmount)}</b> (net ${formatRupiah(cleanNet)})\n` +
          `• Ref: <code>${escapeHtml(partnerRefNo)}</code>\n` +
          `Segera cek status baris WD di database agar tidak terjadi refund ganda.`
        )
      );
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "success",
      reference_id: wdId,
    });

    await logAuditEvent({
      event: "WITHDRAWAL_STATUS_CHANGE",
      severity: updatedSuccess ? "INFO" : "CRITICAL",
      actorId: userId,
      actorEmail: userEmail || null,
      targetId: wdId,
      ip: clientIp,
      country,
      userAgent,
      details: {
        action: "AUTO_DISBURSE_SUCCESS",
        amount: requestedAmount,
        netAmount: cleanNet,
        partnerReferenceNo: partnerRefNo,
        referenceNo: disburseRes.referenceNo,
        responseCode: disburseRes.responseCode,
        customerName: verifiedCustomerName,
        dbUpdateSucceeded: updatedSuccess,
      },
    });

    notifyUserWithdrawalResult({
      userId,
      withdrawalId: wdId,
      outcome: "success",
      amount: requestedAmount,
      netAmount: cleanNet,
      accountNumber: phoneCheck.cleaned,
    });

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "success",
        autoDisbursed: true,
        customerName: verifiedCustomerName,
        referenceNo: disburseRes.referenceNo,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  if (disburseRes.outcome === "MDA_INSUFFICIENT") {
    const updatedMda = await safeUpdateWithdrawal(
      wdId,
      {
        dana_partner_reference_no: null,
        dana_response_code: disburseRes.responseCode,
        dana_response_message: "Menunggu pengisian saldo MDA / persetujuan Admin [attempt:1]",
        updated_at: finishIso,
      },
      "processing"
    );

    if (!updatedMda) {
      console.error("[AUTO_DISBURSE_MDA_DB_UPDATE_FAILED]", {
        withdrawalId: wdId,
        partnerRefNo,
      });
      runInBackground(() =>
        sendAdminMessage(
          `⚠️ <b>WARNING: Gagal Update Status MDA_INSUFFICIENT di DB</b>\n` +
          `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
          `• Nominal: <b>${formatRupiah(requestedAmount)}</b>\n` +
          `Cek manual baris WD agar tidak tertinggal dalam marker DISBURSING.`
        )
      );
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  if (disburseRes.outcome === "PENDING_RECONCILE") {
    const updatedPending = await safeUpdateWithdrawal(
      wdId,
      {
        dana_partner_reference_no: partnerRefNo,
        dana_response_code: disburseRes.responseCode,
        dana_response_message: disburseRes.responseMessage,
        dana_checked_at: finishIso,
        updated_at: finishIso,
      },
      "processing"
    );

    if (!updatedPending) {
      console.error("[AUTO_DISBURSE_PENDING_DB_UPDATE_FAILED]", {
        withdrawalId: wdId,
        partnerRefNo,
        responseCode: disburseRes.responseCode,
      });
      runInBackground(() =>
        sendAdminMessage(
          `🚨 <b>CRITICAL: Gagal Menyimpan Status PENDING_RECONCILE ke DB</b>\n` +
          `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
          `• Ref: <code>${escapeHtml(partnerRefNo)}</code>\n` +
          `• Nominal: <b>${formatRupiah(requestedAmount)}</b>\n` +
          `Segera jalankan rekonsiliasi DANA manual untuk WD ini.`
        )
      );
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: userId,
      type: "withdrawal",
      amount: requestedAmount,
      title: "Penarikan Saldo DANA",
      description: `DANA ${phoneCheck.cleaned} a/n ${verifiedCustomerName}`,
      status: "pending",
      reference_id: wdId,
    });

    notifyAdminWithdrawalIssue({
      withdrawalId: wdId,
      amount: requestedAmount,
      kind: "pending_reconcile",
      responseCode: disburseRes.responseCode,
    });

    return {
      status: 200,
      payload: {
        success: true,
        id: wdId,
        status: "processing",
        autoDisbursed: false,
        pendingDanaConfirm: true,
        customerName: verifiedCustomerName,
        netAmount: cleanNet,
        taxFee: authoritativeTax,
      },
    };
  }

  // DEF_FAILED: atomically reject + refund so a refund failure NEVER leaves status=`rejected` with lost funds
  const failAdminNote = `Gagal cair otomatis DANA (${disburseRes.responseCode})`;
  let rejectAndRefundHandled = false;
  let transitioned = false;

  const { data: atomicRejectRows, error: atomicRejectErr } = await supabaseAdmin.rpc(
    "reject_and_refund_withdrawal_atomic",
    {
      p_withdrawal_id: wdId,
      p_user_id: userId,
      p_amount: requestedAmount,
      p_partner_ref: partnerRefNo,
      p_response_code: disburseRes.responseCode,
      p_response_message: disburseRes.responseMessage,
      p_admin_note: failAdminNote,
    }
  );

  if (!atomicRejectErr && Array.isArray(atomicRejectRows) && atomicRejectRows.length > 0) {
    rejectAndRefundHandled = true;
    const row = atomicRejectRows[0] as { transitioned?: boolean; refunded?: boolean };
    transitioned = Boolean(row.transitioned);
  }

  if (!rejectAndRefundHandled) {
    // Fallback when `reject_and_refund_withdrawal_atomic` migration has not yet been applied:
    // Refund FIRST while status remains `processing`; only mark `rejected` AFTER refund succeeds.
    try {
      await atomicRefundWithdrawal({
        withdrawalId: wdId,
        userId,
        amount: requestedAmount,
      });
    } catch (refundErr) {
      console.error("[AUTO_DISBURSE_DEF_FAILED_REFUND_ERROR]", {
        withdrawalId: wdId,
        userId,
        amount: requestedAmount,
        responseCode: disburseRes.responseCode,
        error: refundErr instanceof Error ? refundErr.message : String(refundErr),
      });

      // Keep status as `processing` so cron/admin recovery can still pick it up
      await safeUpdateWithdrawal(
        wdId,
        {
          dana_partner_reference_no: partnerRefNo,
          dana_response_code: "REFUND_FAILED",
          dana_response_message: `Disburse gagal (${disburseRes.responseCode}), refund otomatis gagal — butuh pemulihan`,
          dana_checked_at: finishIso,
          updated_at: finishIso,
          admin_note: `CRITICAL: Disburse gagal (${disburseRes.responseCode}) & refund gagal — status ditahan di processing`,
        },
        "processing"
      );

      runInBackground(() =>
        sendAdminMessage(
          `🚨 <b>CRITICAL: Disburse Gagal &amp; Refund Gagal (Status Ditahan)</b>\n` +
          `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
          `• User ID: <code>${escapeHtml(userId)}</code>\n` +
          `• Nominal: <b>${formatRupiah(requestedAmount)}</b>\n` +
          `• Kode DANA: <code>${escapeHtml(disburseRes.responseCode)}</code>\n` +
          `Status WD DITAHAN di <code>processing</code> (bukan rejected) agar saldo tidak hilang permanen. Segera pulihkan/rekonsiliasi.`
        )
      );

      return {
        status: 500,
        payload: {
          success: false,
          code: "REFUND_RECOVERY_PENDING",
          error:
            "Pencairan ditolak DANA dan pengembalian saldo otomatis sedang menunggu pemulihan sistem. Admin telah diberi notifikasi.",
        },
      };
    }

    transitioned = await safeUpdateWithdrawal(
      wdId,
      {
        status: "rejected",
        updated_at: finishIso,
        dana_partner_reference_no: partnerRefNo,
        dana_response_code: disburseRes.responseCode,
        dana_response_message: disburseRes.responseMessage,
        dana_checked_at: finishIso,
        admin_note: failAdminNote,
      },
      "processing"
    );

    if (!transitioned) {
      console.error("[AUTO_DISBURSE_REJECT_STATUS_UPDATE_FAILED_AFTER_REFUND]", {
        withdrawalId: wdId,
        userId,
        amount: requestedAmount,
      });
      runInBackground(() =>
        sendAdminMessage(
          `🚨 <b>CRITICAL: Refund Sukses Tetapi Update Status ke Rejected Gagal</b>\n` +
          `• WD ID: <code>${escapeHtml(wdId)}</code>\n` +
          `• Nominal: <b>${formatRupiah(requestedAmount)}</b>\n` +
          `Segera cek baris WD agar status sinkron dengan refund yang sudah masuk.`
        )
      );
    }
  }

  if (transitioned) {
    notifyUserWithdrawalResult({
      userId,
      withdrawalId: wdId,
      outcome: "rejected",
      amount: requestedAmount,
      netAmount: cleanNet,
      accountNumber: phoneCheck.cleaned,
      reason: "Pencairan gagal diproses oleh DANA.",
    });

    notifyAdminWithdrawalIssue({
      withdrawalId: wdId,
      amount: requestedAmount,
      kind: "auto_failed",
      responseCode: disburseRes.responseCode,
    });
  }

  return {
    status: 400,
    payload: {
      success: false,
      code: disburseRes.responseCode,
      error:
        disburseRes.friendlyError ||
        "Pencairan ke DANA ditolak oleh sistem DANA. Saldo Anda telah dikembalikan utuh.",
    },
  };
}
