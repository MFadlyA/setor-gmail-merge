import { supabaseAdmin } from "@/lib/supabase/admin";
import { incrementEmailRequestFulfilled } from "@/lib/email-requests";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { isDanaConfigured } from "@/lib/dana/client";
import {
  checkMdaBalance,
  disburseToDana,
  generateDeterministicWithdrawalRefNo,
  parseWithdrawalAttemptNumber,
  queryTopUpStatus,
} from "@/lib/dana/disbursement";
import { atomicRefundWithdrawal } from "@/lib/dana/refund";
import { isAcceptedDepositStatus, isRejectedDepositStatus } from "@/lib/mock-data";
import { type InlineKeyboardMarkup, runInBackground, sendAdminMessage } from "./api";
import { categoryLabel, escapeHtml, formatRupiah, formatWib, maskPhone } from "./format";
import { findProfileByChatId } from "./link";
import { notifyUserDepositResult, notifyUserWithdrawalResult } from "./user-notify";

const IN_FLIGHT_DISBURSE_GUARD_MS = 120_000;
const TELEGRAM_BOT_MAX_APPROVE_IDR = 500_000;

async function safeUpdateWdRow(
  id: string,
  payload: Record<string, unknown>,
  expectedPrevStatus?: string,
  options?: { blockIfDisbursing?: boolean }
): Promise<{ updated: boolean; error?: unknown }> {
  let q = supabaseAdmin.from("withdrawals").update(payload).eq("id", id);
  if (expectedPrevStatus !== undefined) {
    q = q.eq("status", expectedPrevStatus);
  }
  if (options?.blockIfDisbursing) {
    q = q.or(
      "dana_response_code.is.null,and(dana_response_code.neq.ADMIN_DISBURSING,dana_response_code.neq.DISBURSING)"
    );
  }
  let { data, error } = await q.select("id");

  if (error && /dana_/i.test(error.message || "")) {
    const cleanPayload = { ...payload };
    delete cleanPayload.dana_partner_reference_no;
    delete cleanPayload.dana_reference_no;
    delete cleanPayload.dana_response_code;
    delete cleanPayload.dana_response_message;
    delete cleanPayload.dana_checked_at;

    let retryQ = supabaseAdmin.from("withdrawals").update(cleanPayload).eq("id", id);
    if (expectedPrevStatus !== undefined) {
      retryQ = retryQ.eq("status", expectedPrevStatus);
    }
    const retry = await retryQ.select("id");
    data = retry.data;
    error = retry.error;
  }

  return { updated: Boolean(data && data.length > 0), error };
}

export function buildSingleDepositAdminMarkup(depositId: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "✅ Terima", callback_data: `a:ds1:a:${depositId}` },
        { text: "❌ Tolak", callback_data: `a:ds1:r:${depositId}` },
      ],
    ],
  };
}

export function buildSingleWdAdminMarkup(withdrawalId: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "✅ ACC & Cairkan", callback_data: `a:ws1:a:${withdrawalId}` },
        { text: "❌ Tolak & Refund", callback_data: `a:ws1:r:${withdrawalId}` },
      ],
    ],
  };
}

export async function renderSingleDepositCard(depositId: string): Promise<{
  html: string;
  markup?: InlineKeyboardMarkup;
} | null> {
  const { data: d } = await supabaseAdmin
    .from("deposits")
    .select("id, gmail, category_id, amount, status, created_at")
    .eq("id", depositId)
    .maybeSingle();

  if (!d) return null;

  const isFinal = isAcceptedDepositStatus(d.status) || isRejectedDepositStatus(d.status);
  const html =
    `📥 <b>Setoran</b>\n` +
    `<code>${escapeHtml(d.gmail)}</code> • ${escapeHtml(
      categoryLabel(d.category_id)
    )} • ${formatRupiah(Number(d.amount) || 0)}\n` +
    `Status: <b>${escapeHtml(String(d.status || "pending"))}</b> • ${formatWib(d.created_at)}`;

  return {
    html,
    markup: isFinal ? undefined : buildSingleDepositAdminMarkup(String(d.id)),
  };
}

export async function renderSingleWdCard(withdrawalId: string): Promise<{
  html: string;
  markup?: InlineKeyboardMarkup;
} | null> {
  const { data: w } = await supabaseAdmin
    .from("withdrawals")
    .select("id, amount, net_amount, tax_fee, account_number, account_name, status, created_at")
    .eq("id", withdrawalId)
    .maybeSingle();

  if (!w) return null;

  const st = String(w.status || "").toLowerCase();
  const amt = Number(w.amount) || 0;
  const net = Math.max(0, Number(w.net_amount) || amt - (Number(w.tax_fee) || 0));
  const isPending = st === "processing" || st === "pending";

  const html =
    `🏧 <b>WD #<code>${escapeHtml(String(w.id).slice(0, 8))}</code></b>\n` +
    `Nominal: <b>${formatRupiah(amt)}</b> (net ${formatRupiah(net)})\n` +
    `Tujuan: DANA ${escapeHtml(maskPhone(w.account_number))} a/n <b>${escapeHtml(
      w.account_name || "-"
    )}</b>\n` +
    `Status: <b>${escapeHtml(String(w.status || "processing"))}</b> • ${formatWib(w.created_at)}`;

  return {
    html,
    markup: isPending ? buildSingleWdAdminMarkup(String(w.id)) : undefined,
  };
}

export async function buildDepositConfirmationPrompt(
  depositId: string,
  action: "accept" | "reject",
  originMode: "list" | "single"
): Promise<{ html: string; markup?: InlineKeyboardMarkup }> {
  const { data: d } = await supabaseAdmin
    .from("deposits")
    .select("id, gmail, category_id, amount, status, created_at")
    .eq("id", depositId)
    .maybeSingle();

  if (!d) {
    return { html: `❌ Data setoran tidak ditemukan.` };
  }

  if (isAcceptedDepositStatus(d.status) || isRejectedDepositStatus(d.status)) {
    return {
      html:
        `ℹ️ Setoran <code>${escapeHtml(d.gmail)}</code> sudah berstatus <b>${escapeHtml(
          d.status
        )}</b>.`,
    };
  }

  const amt = Number(d.amount) || 1500;
  const verb = action === "accept" ? "TERIMA (+Saldo User)" : "TOLAK";
  const confirmBtnText =
    action === "accept"
      ? `✅ Ya, Terima (+${formatRupiah(amt)})`
      : `❌ Ya, Tolak Setoran`;
  const cancelCb = originMode === "single" ? `a:ds0:${d.id}` : "a:d0:list";

  return {
    html: [
      `⚠️ <b>Konfirmasi Aksi Admin (Ketukan ke-2)</b>`,
      `Aksi: <b>${verb}</b>`,
      `• Gmail: <code>${escapeHtml(d.gmail)}</code>`,
      `• Kategori: ${escapeHtml(categoryLabel(d.category_id))}`,
      `• Nominal: <b>${formatRupiah(amt)}</b>`,
      `• Waktu masuk: ${formatWib(d.created_at)}`,
    ].join("\n"),
    markup: {
      inline_keyboard: [
        [{ text: confirmBtnText, callback_data: `a:d2:${action === "accept" ? "a" : "r"}:${d.id}` }],
        [{ text: "↩️ Batal (Tidak Ubah)", callback_data: cancelCb }],
      ],
    },
  };
}

export async function buildWdConfirmationPrompt(
  withdrawalId: string,
  action: "approve" | "reject",
  originMode: "list" | "single"
): Promise<{ html: string; markup?: InlineKeyboardMarkup }> {
  const { data: w } = await supabaseAdmin
    .from("withdrawals")
    .select("id, amount, net_amount, tax_fee, account_number, account_name, status, created_at")
    .eq("id", withdrawalId)
    .maybeSingle();

  if (!w) {
    return { html: `❌ Data penarikan tidak ditemukan.` };
  }

  const st = String(w.status || "").toLowerCase();
  if (!["processing", "pending"].includes(st)) {
    return {
      html: `ℹ️ WD #<code>${escapeHtml(
        String(w.id).slice(0, 8)
      )}</code> sudah berstatus <b>${escapeHtml(w.status)}</b>.`,
    };
  }

  const amt = Number(w.amount) || 0;
  const net = Math.max(0, Number(w.net_amount) || amt - (Number(w.tax_fee) || 0));
  const verb =
    action === "approve"
      ? `SETUJUI & CAIRKAN OTOMATIS DANA (${formatRupiah(net)})`
      : `TOLAK & REFUND SALDO USER (${formatRupiah(amt)})`;
  const confirmBtnText =
    action === "approve"
      ? `✅ Ya, Cairkan ${formatRupiah(net)}`
      : `❌ Ya, Tolak & Refund`;
  const cancelCb = originMode === "single" ? `a:ws0:${w.id}` : "a:w0:list";

  return {
    html: [
      `⚠️ <b>Konfirmasi WD Admin (Ketukan ke-2)</b>`,
      `Aksi: <b>${verb}</b>`,
      `• ID: #<code>${escapeHtml(String(w.id).slice(0, 8))}</code>`,
      `• Tujuan: DANA <code>${escapeHtml(maskPhone(w.account_number))}</code> a/n <b>${escapeHtml(
        w.account_name || "-"
      )}</b>`,
      `• Jumlah WD: <b>${formatRupiah(amt)}</b> (net <b>${formatRupiah(net)}</b>)`,
      `• Waktu ajuan: ${formatWib(w.created_at)}`,
    ].join("\n"),
    markup: {
      inline_keyboard: [
        [
          {
            text: confirmBtnText,
            callback_data: `a:w2:${action === "approve" ? "a" : "r"}:${w.id}`,
          },
        ],
        [{ text: "↩️ Batal (Tidak Ubah)", callback_data: cancelCb }],
      ],
    },
  };
}

export async function adminBotUpdateDepositStatus(params: {
  depositId: string;
  action: "accept" | "reject";
  adminChatId: string;
}): Promise<{ ok: boolean; html: string }> {
  const { depositId, action, adminChatId } = params;

  const { data: deposit, error: fetchErr } = await supabaseAdmin
    .from("deposits")
    .select("id, user_id, gmail, category_id, amount, status, request_id")
    .eq("id", depositId)
    .maybeSingle();

  if (fetchErr || !deposit) {
    return { ok: false, html: `❌ Data setoran Gmail tidak ditemukan.` };
  }

  const prevStatus = String(deposit.status || "pending");
  if (isAcceptedDepositStatus(prevStatus)) {
    return {
      ok: false,
      html: `ℹ️ Setoran <code>${escapeHtml(
        deposit.gmail
      )}</code> sudah berstatus <b>Diterima</b> sebelumnya.`,
    };
  }
  if (action === "reject" && isRejectedDepositStatus(prevStatus)) {
    return {
      ok: false,
      html: `ℹ️ Setoran <code>${escapeHtml(
        deposit.gmail
      )}</code> sudah berstatus <b>Ditolak</b> sebelumnya.`,
    };
  }

  const canonicalStatus = action === "accept" ? "accepted" : "rejected";
  const nowStr = new Date().toISOString();

  const { data: updatedRows, error: updErr } = await supabaseAdmin
    .from("deposits")
    .update({
      status: canonicalStatus,
      updated_at: nowStr,
    })
    .eq("id", depositId)
    .eq("status", prevStatus)
    .select("id");

  if (updErr || !updatedRows || updatedRows.length === 0) {
    return {
      ok: false,
      html: `⚠️ Status setoran sudah berubah oleh permintaan lain.`,
    };
  }

  const rewardAmount = Number(deposit.amount) || 1500;

  if (canonicalStatus === "accepted") {
    // Compare-and-swap wallet credit loop (prevents concurrent balance overwrite)
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: wallet } = await supabaseAdmin
        .from("wallets")
        .select("balance, total_earned")
        .eq("user_id", deposit.user_id)
        .maybeSingle();

      if (!wallet) break;

      const prevBal = Number(wallet.balance) || 0;
      const prevEarned = Number(wallet.total_earned) || 0;
      const { data: credited } = await supabaseAdmin
        .from("wallets")
        .update({
          balance: prevBal + rewardAmount,
          total_earned: prevEarned + rewardAmount,
          updated_at: nowStr,
        })
        .eq("user_id", deposit.user_id)
        .eq("balance", prevBal)
        .select("balance");

      if (credited && credited.length > 0) break;
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: deposit.user_id,
      type: "deposit",
      amount: rewardAmount,
      title: "Setoran Gmail Diterima",
      description: `Setoran akun Gmail (${deposit.gmail}) berhasil diverifikasi oleh Admin.`,
      status: "success",
    });

    if (deposit.request_id) {
      await incrementEmailRequestFulfilled(String(deposit.request_id));
    }
  }

  const adminProfile = await findProfileByChatId(adminChatId);
  const actorTag = `telegram:${adminChatId}`;

  await logAuditEvent({
    event: "DEPOSIT_STATUS_CHANGE",
    severity: "INFO",
    actorId: adminProfile?.id || null,
    actorEmail: actorTag,
    targetId: depositId,
    ip: "telegram-admin-bot",
    details: {
      source: "telegram_bot",
      actor: actorTag,
      gmail: deposit.gmail,
      prevStatus,
      newStatus: canonicalStatus,
    },
  });

  notifyUserDepositResult({
    userId: String(deposit.user_id),
    gmail: String(deposit.gmail || ""),
    outcome: action === "accept" ? "accepted" : "rejected",
    amount: rewardAmount,
  });

  return {
    ok: true,
    html:
      canonicalStatus === "accepted"
        ? `✅ <b>Setoran Diterima!</b>\nGmail <code>${escapeHtml(
          deposit.gmail
        )}</code> diterima (+<b>${formatRupiah(rewardAmount)}</b> ke saldo user).`
        : `❌ <b>Setoran Ditolak.</b>\nGmail <code>${escapeHtml(
          deposit.gmail
        )}</code> ditandai Ditolak &amp; user telah diberi tahu.`,
  };
}

export async function adminBotProcessWithdrawal(params: {
  withdrawalId: string;
  action: "approve" | "reject";
  adminChatId: string;
}): Promise<{ ok: boolean; html: string }> {
  const { withdrawalId, action, adminChatId } = params;
  const actorTag = `telegram:${adminChatId}`;
  const adminProfile = await findProfileByChatId(adminChatId);

  const { data: wd, error: getErr } = await supabaseAdmin
    .from("withdrawals")
    .select("*")
    .eq("id", withdrawalId)
    .maybeSingle();

  if (getErr || !wd) {
    return { ok: false, html: `❌ Data penarikan tidak ditemukan.` };
  }

  const prevWdStatus = String(wd.status || "processing");
  if (!["processing", "pending"].includes(prevWdStatus.toLowerCase())) {
    return {
      ok: false,
      html: `ℹ️ Penarikan #<code>${escapeHtml(
        withdrawalId.slice(0, 8)
      )}</code> sudah berstatus <b>${escapeHtml(prevWdStatus)}</b>.`,
    };
  }

  const wdAmount = Number(wd.amount) || 0;
  const netAmountToSend = Math.max(
    0,
    Number(wd.net_amount) || wdAmount - (Number(wd.tax_fee) || 0)
  );
  const existingPartnerRef =
    typeof wd.dana_partner_reference_no === "string" && wd.dana_partner_reference_no.trim()
      ? wd.dana_partner_reference_no.trim()
      : null;
  const nowIso = new Date().toISOString();

  // Guard: reject any admin action while a DANA disbursement is actively in-flight (< 120s)
  const currentRespCode = String(wd.dana_response_code || "");
  const wdUpdatedMs = wd.updated_at ? new Date(wd.updated_at).getTime() : 0;
  if (
    (currentRespCode === "DISBURSING" || currentRespCode === "ADMIN_DISBURSING") &&
    Number.isFinite(wdUpdatedMs) &&
    Date.now() - wdUpdatedMs < IN_FLIGHT_DISBURSE_GUARD_MS
  ) {
    return {
      ok: false,
      html: `⏳ Pencairan DANA untuk WD ini sedang berjalan (in-flight). Tunggu hingga 2 menit atau tunggu rekonsiliasi otomatis.`,
    };
  }

  // Safety check if prior DANA disbursement attempt was initiated
  if (existingPartnerRef) {
    if (!isDanaConfigured()) {
      return {
        ok: false,
        html: `❌ Tidak dapat memproses WD yang sudah memiliki referensi DANA saat kredensial DANA belum aktif (fail-closed).`,
      };
    }

    const priorStatus = await queryTopUpStatus(
      existingPartnerRef,
      wd.dana_reference_no || undefined
    );

    if (priorStatus.mappedOutcome === "SUCCESS") {
      const { updated } = await safeUpdateWdRow(
        withdrawalId,
        {
          status: "success",
          processed_at: nowIso,
          updated_at: nowIso,
          dana_reference_no: priorStatus.originalReferenceNo || wd.dana_reference_no || null,
          dana_response_code: `STATUS_${priorStatus.latestTransactionStatus}`,
          dana_response_message:
            priorStatus.transactionStatusDesc || "Success via Inquiry Status",
          dana_checked_at: nowIso,
          admin_note: "Terverifikasi sudah Berhasil di DANA (00 Success)",
        },
        prevWdStatus
      );

      if (updated) {
        await supabaseAdmin
          .from("transactions")
          .update({ status: "success" })
          .eq("reference_id", withdrawalId)
          .eq("type", "withdrawal");

        await logAuditEvent({
          event: "WITHDRAWAL_STATUS_CHANGE",
          severity: "INFO",
          actorId: adminProfile?.id || null,
          actorEmail: actorTag,
          targetId: withdrawalId,
          ip: "telegram-admin-bot",
          details: {
            source: "telegram_bot",
            actor: actorTag,
            action: "VERIFIED_PRIOR_DANA_SUCCESS",
            amount: wdAmount,
            netAmount: netAmountToSend,
          },
        });

        notifyUserWithdrawalResult({
          userId: String(wd.user_id),
          withdrawalId,
          outcome: "success",
          amount: wdAmount,
          netAmount: netAmountToSend,
          accountNumber: String(wd.account_number || ""),
        });
      }

      if (action === "reject") {
        return {
          ok: false,
          html: `⚠️ Tidak dapat menolak: dana ternyata <b>SUDAH BERHASIL</b> masuk ke DANA user! Status otomatis disinkronkan ke <b>Berhasil</b>.`,
        };
      }

      return {
        ok: true,
        html: `✅ Transaksi terverifikasi sudah <b>Berhasil</b> di DANA!`,
      };
    }

    if (priorStatus.mappedOutcome === "PENDING") {
      return {
        ok: false,
        html: `⏳ Transaksi ini masih berstatus <b>Pending</b> di DANA. Tunggu rekonsiliasi otomatis.`,
      };
    }

    // Fail-closed: UNKNOWN or NOT_FOUND MUST NOT fall through to retry or reject+refund
    if (priorStatus.mappedOutcome !== "FAILED") {
      return {
        ok: false,
        html:
          `⚠️ Status percobaan DANA sebelumnya belum dapat dipastikan (<code>${escapeHtml(
            priorStatus.mappedOutcome
          )}</code>). Aksi ditolak demi mencegah pencairan/refund ganda — tunggu rekonsiliasi otomatis.`,
      };
    }
  }

  if (action === "approve") {
    if (wdAmount > TELEGRAM_BOT_MAX_APPROVE_IDR) {
      return {
        ok: false,
        html:
          `🔒 <b>Batas Keamanan Bot Telegram</b>\n` +
          `Penarikan di atas <b>${formatRupiah(TELEGRAM_BOT_MAX_APPROVE_IDR)}</b> ` +
          `(${formatRupiah(wdAmount)}) wajib disetujui melalui Panel Web Admin (login Google OAuth).`,
      };
    }

    if (!isDanaConfigured()) {
      return {
        ok: false,
        html: `❌ Kredensial API DANA belum aktif di environment server.`,
      };
    }

    const mda = await checkMdaBalance();
    if (mda.ok && typeof mda.balanceIdr === "number" && mda.balanceIdr < netAmountToSend) {
      return {
        ok: false,
        html:
          `❌ <b>Saldo MDA DANA tidak mencukupi!</b>\n` +
          `Tersedia: ${formatRupiah(mda.balanceIdr)} | Butuh: ${formatRupiah(
            netAmountToSend
          )}.\nTop-up MDA terlebih dahulu lalu ACC kembali.`,
      };
    }

    const priorAttempt = parseWithdrawalAttemptNumber(
      existingPartnerRef,
      typeof wd.dana_response_message === "string" ? wd.dana_response_message : null
    );
    const currentAttempt = priorAttempt + 1;
    const partnerRefNo = generateDeterministicWithdrawalRefNo(withdrawalId, currentAttempt);

    let claimQ = supabaseAdmin
      .from("withdrawals")
      .update({
        dana_partner_reference_no: partnerRefNo,
        dana_response_code: "ADMIN_DISBURSING",
        updated_at: nowIso,
      })
      .eq("id", withdrawalId)
      .eq("status", prevWdStatus)
      .or(
        "dana_response_code.is.null,and(dana_response_code.neq.ADMIN_DISBURSING,dana_response_code.neq.DISBURSING)"
      );

    if (existingPartnerRef === null) {
      claimQ = claimQ.is("dana_partner_reference_no", null);
    } else {
      claimQ = claimQ.eq("dana_partner_reference_no", existingPartnerRef);
    }

    const { data: claimedRows, error: claimErr } = await claimQ.select("id");
    const claimed = Boolean(!claimErr && claimedRows && claimedRows.length > 0);

    if (claimErr || !claimed) {
      return {
        ok: false,
        html: `⚠️ Status penarikan sedang atau sudah diproses oleh permintaan lain.`,
      };
    }

    const disburseRes = await disburseToDana({
      partnerReferenceNo: partnerRefNo,
      phoneNumber: String(wd.account_number || ""),
      amountIdr: netAmountToSend,
      notes: `Approve WD Bot #${withdrawalId.slice(0, 8)}`,
    });

    const doneIso = new Date().toISOString();

    if (disburseRes.outcome === "SUCCESS") {
      const { updated: finalizedSuccess } = await safeUpdateWdRow(
        withdrawalId,
        {
          status: "success",
          processed_at: doneIso,
          updated_at: doneIso,
          dana_partner_reference_no: partnerRefNo,
          dana_reference_no: disburseRes.referenceNo || null,
          dana_response_code: disburseRes.responseCode,
          dana_response_message: disburseRes.responseMessage,
          dana_checked_at: doneIso,
          admin_note: disburseRes.inconsistentFlag
            ? "Disetujui Admin via Bot (4043818 — cek portal DANA)"
            : "Disetujui Admin via Bot Telegram & cair otomatis ke DANA",
        },
        prevWdStatus
      );

      if (!finalizedSuccess) {
        console.error("[DANA_BOT_DISBURSE_SUCCESS_STATUS_CONFLICT]", {
          withdrawalId,
          partnerRefNo,
          referenceNo: disburseRes.referenceNo,
          expectedPrevStatus: prevWdStatus,
        });
        runInBackground(() =>
          sendAdminMessage(
            `🚨 <b>CRITICAL: Dana Cair via Bot tetapi Status DB Berubah</b>\n` +
            `• WD ID: <code>${escapeHtml(withdrawalId)}</code>\n` +
            `• Nominal: <b>${formatRupiah(netAmountToSend)}</b>\n` +
            `• Ref: <code>${escapeHtml(partnerRefNo)}</code>\n` +
            `Segera periksa apakah WD terlanjur ditolak/di-refund paralel.`
          )
        );
        return {
          ok: false,
          html: `🚨 Dana cair di DANA tetapi status DB sudah berubah. Segera cek manual di panel Admin.`,
        };
      }

      await supabaseAdmin
        .from("transactions")
        .update({ status: "success" })
        .eq("reference_id", withdrawalId)
        .eq("type", "withdrawal");

      await logAuditEvent({
        event: "WITHDRAWAL_STATUS_CHANGE",
        severity: "INFO",
        actorId: adminProfile?.id || null,
        actorEmail: actorTag,
        targetId: withdrawalId,
        ip: "telegram-admin-bot",
        details: {
          source: "telegram_bot",
          actor: actorTag,
          action: "ADMIN_BOT_APPROVE_DANA_SUCCESS",
          amount: wdAmount,
          netAmount: netAmountToSend,
          partnerReferenceNo: partnerRefNo,
          referenceNo: disburseRes.referenceNo,
          responseCode: disburseRes.responseCode,
        },
      });

      notifyUserWithdrawalResult({
        userId: String(wd.user_id),
        withdrawalId,
        outcome: "success",
        amount: wdAmount,
        netAmount: netAmountToSend,
        accountNumber: String(wd.account_number || ""),
      });

      return {
        ok: true,
        html:
          `✅ <b>WD Berhasil Dicairkan!</b>\n` +
          `• ID: #<code>${escapeHtml(withdrawalId.slice(0, 8))}</code>\n` +
          `• Nominal terkirim: <b>${formatRupiah(netAmountToSend)}</b>\n` +
          `• Tujuan: DANA <code>${escapeHtml(maskPhone(wd.account_number))}</code>`,
      };
    }

    if (disburseRes.outcome === "MDA_INSUFFICIENT") {
      await safeUpdateWdRow(
        withdrawalId,
        {
          dana_partner_reference_no: null,
          dana_response_code: disburseRes.responseCode,
          dana_response_message: `${disburseRes.responseMessage || "Insufficient MDA"} [attempt:${currentAttempt}]`,
          updated_at: doneIso,
        },
        prevWdStatus
      );

      return {
        ok: false,
        html: `❌ Saldo MDA DANA tidak mencukupi (4033814). Silakan top-up MDA terlebih dahulu.`,
      };
    }

    if (disburseRes.outcome === "PENDING_RECONCILE") {
      await safeUpdateWdRow(
        withdrawalId,
        {
          dana_partner_reference_no: partnerRefNo,
          dana_response_code: disburseRes.responseCode,
          dana_response_message: disburseRes.responseMessage,
          dana_checked_at: doneIso,
          updated_at: doneIso,
        },
        prevWdStatus
      );

      return {
        ok: true,
        html: `⏳ DANA merespons Pending/Timeout. Dana ditahan di status <b>Diproses</b> dan akan disinkronkan oleh cron rekonsiliasi otomatis.`,
      };
    }

    // DEF_FAILED -> mark ditolak + atomic refund
    const { updated: markedFailed } = await safeUpdateWdRow(
      withdrawalId,
      {
        status: "rejected",
        updated_at: doneIso,
        dana_partner_reference_no: partnerRefNo,
        dana_response_code: disburseRes.responseCode,
        dana_response_message: disburseRes.responseMessage,
        dana_checked_at: doneIso,
        admin_note: `Gagal Disbursement DANA via Bot (${disburseRes.responseCode})`,
      },
      prevWdStatus
    );

    if (markedFailed) {
      await supabaseAdmin
        .from("transactions")
        .update({ status: "failed" })
        .eq("reference_id", withdrawalId)
        .eq("type", "withdrawal");

      await atomicRefundWithdrawal({
        withdrawalId,
        userId: String(wd.user_id),
        amount: wdAmount,
      });

      await logAuditEvent({
        event: "WITHDRAWAL_STATUS_CHANGE",
        severity: "WARNING",
        actorId: adminProfile?.id || null,
        actorEmail: actorTag,
        targetId: withdrawalId,
        ip: "telegram-admin-bot",
        details: {
          source: "telegram_bot",
          actor: actorTag,
          action: "ADMIN_BOT_APPROVE_DANA_DEF_FAILED",
          amount: wdAmount,
          responseCode: disburseRes.responseCode,
        },
      });

      notifyUserWithdrawalResult({
        userId: String(wd.user_id),
        withdrawalId,
        outcome: "rejected",
        amount: wdAmount,
        netAmount: netAmountToSend,
        accountNumber: String(wd.account_number || ""),
        reason: "Pencairan gagal diproses oleh DANA.",
      });
    }

    return {
      ok: false,
      html: `❌ Pencairan ditolak oleh DANA (${escapeHtml(
        disburseRes.responseCode
      )}). Saldo user telah dikembalikan otomatis.`,
    };
  }

  // Action: `reject` -> manual admin rejection + atomic wallet refund
  const { updated, error: updErr } = await safeUpdateWdRow(
    withdrawalId,
    {
      status: "rejected",
      admin_note: "Ditolak oleh Admin via Bot Telegram",
      updated_at: nowIso,
    },
    prevWdStatus,
    { blockIfDisbursing: true }
  );

  if (updErr || !updated) {
    return {
      ok: false,
      html: `⚠️ Status penarikan sudah berubah oleh permintaan lain.`,
    };
  }

  await supabaseAdmin
    .from("transactions")
    .update({ status: "failed" })
    .eq("reference_id", withdrawalId)
    .eq("type", "withdrawal");

  await atomicRefundWithdrawal({
    withdrawalId,
    userId: String(wd.user_id),
    amount: wdAmount,
  });

  await logAuditEvent({
    event: "WITHDRAWAL_STATUS_CHANGE",
    severity: "INFO",
    actorId: adminProfile?.id || null,
    actorEmail: actorTag,
    targetId: withdrawalId,
    ip: "telegram-admin-bot",
    details: {
      source: "telegram_bot",
      actor: actorTag,
      action: "ADMIN_BOT_REJECT_WITHDRAWAL",
      prevStatus: prevWdStatus,
      newStatus: "rejected",
      amount: wdAmount,
    },
  });

  notifyUserWithdrawalResult({
    userId: String(wd.user_id),
    withdrawalId,
    outcome: "rejected",
    amount: wdAmount,
    netAmount: netAmountToSend,
    accountNumber: String(wd.account_number || ""),
    reason: "Ditolak oleh Admin.",
  });

  return {
    ok: true,
    html:
      `↩️ <b>Penarikan Ditolak &amp; Saldo Dikembalikan.</b>\n` +
      `• ID: #<code>${escapeHtml(withdrawalId.slice(0, 8))}</code>\n` +
      `• Refund ke user: <b>${formatRupiah(wdAmount)}</b>`,
  };
}
