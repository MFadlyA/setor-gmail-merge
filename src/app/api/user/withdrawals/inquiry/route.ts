import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  checkRateLimit as checkIpRateLimit,
  checkRateLimitByKey,
} from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import {
  validateEWalletNumber,
  sanitizeErrorMessage,
  MAX_INSTANT_WITHDRAWAL,
} from "@/lib/security";
import { isDanaConfigured } from "@/lib/dana/client";
import {
  AUTO_DISBURSE_MAX_AMOUNT,
  inquireDanaAccount,
} from "@/lib/dana/disbursement";

export const dynamic = "force-dynamic";

function maskCustomerName(rawName?: string | null): string {
  const clean = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!clean) return "Pengguna DANA";
  return clean
    .split(" ")
    .map((word) => {
      if (word.length <= 1) return "*";
      if (word.length === 2) return `${word[0]}*`;
      if (word.length <= 4) return `${word.slice(0, 2)}${"*".repeat(word.length - 2)}`;
      return `${word.slice(0, 2)}${"*".repeat(word.length - 2)}`;
    })
    .join(" ");
}

function extractBearerOrCookieToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return (
    req.cookies.get("sb-access-token")?.value ||
    req.cookies.get("sb-auth-token")?.value ||
    null
  );
}

/**
 * Pre-withdrawal DANA Account Inquiry (`POST /api/user/withdrawals/inquiry`)
 * Verifies destination DANA number & returns `customerName` + limits so the user can confirm
 * the recipient name before submitting their withdrawal.
 */
export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req, { requireOrigin: true });
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const ipRate = checkIpRateLimit(
    req,
    { maxRequests: 15, windowMs: 60_000 },
    "user_dana_inquiry_ip"
  );
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak pengecekan nomor DANA. Tunggu sebentar." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  try {
    const token = extractBearerOrCookieToken(req);
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak ditemukan." },
        { status: 401 }
      );
    }

    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak sah atau kedaluwarsa." },
        { status: 401 }
      );
    }

    const user = authData.user;
    if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) {
      return NextResponse.json(
        { success: false, error: "Akun Anda sedang diblokir dari melakukan penarikan." },
        { status: 403 }
      );
    }

    const userRate = checkRateLimitByKey(`user_dana_inquiry:${user.id}`, {
      maxRequests: 8,
      windowMs: 60_000,
    });
    if (!userRate.success) {
      return NextResponse.json(
        { success: false, error: "Terlalu banyak pengecekan nomor DANA untuk akun ini. Tunggu sebentar." },
        { status: 429, headers: { "Retry-After": String(userRate.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Payload pengecekan akun DANA tidak valid." },
        { status: 400 }
      );
    }

    const phoneCheck = validateEWalletNumber(body.accountNumber);
    if (!phoneCheck.valid) {
      return NextResponse.json(
        { success: false, error: phoneCheck.error || "Nomor DANA tidak valid." },
        { status: 400 }
      );
    }

    const rawAmount = Math.floor(Number(body.amount) || 0);
    if (!Number.isFinite(rawAmount) || rawAmount < 1000 || rawAmount > MAX_INSTANT_WITHDRAWAL) {
      return NextResponse.json(
        { success: false, error: "Nominal penarikan tidak valid." },
        { status: 400 }
      );
    }

    // Load CMS config & user wallet in parallel
    let danaTax = 0;
    let authoritativeMinWithdrawal = 5000;
    let hasCmsMinWithdrawal = false;

    const [{ data: cfgRow }, { data: walletRow, error: walletErr }] = await Promise.all([
      supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", "site_config")
        .maybeSingle(),
      supabaseAdmin
        .from("wallets")
        .select("balance, minimum_withdrawal")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);

    if (cfgRow?.value) {
      try {
        const parsed = typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
        if (parsed?.is_maintenance_mode) {
          return NextResponse.json(
            {
              success: false,
              error: parsed.maintenance_message || "Platform sedang dalam pemeliharaan sistem.",
            },
            { status: 503 }
          );
        }
        if (parsed?.is_withdrawal_active === false || parsed?.is_dana_active === false) {
          return NextResponse.json(
            { success: false, error: "Layanan penarikan DANA sedang dinonaktifkan sementara." },
            { status: 403 }
          );
        }
        if (
          Number.isFinite(Number(parsed?.min_withdrawal)) &&
          Number(parsed.min_withdrawal) >= 1000
        ) {
          authoritativeMinWithdrawal = Math.floor(Number(parsed.min_withdrawal));
          hasCmsMinWithdrawal = true;
        }
        danaTax =
          parsed?.tax_dana_active === false
            ? 0
            : Math.max(0, Math.floor(Number(parsed?.tax_dana) || 0));
      } catch {
        // use defaults
      }
    }

    if (walletErr || !walletRow) {
      return NextResponse.json(
        { success: false, error: "Data dompet tidak ditemukan." },
        { status: 404 }
      );
    }

    const effectiveMin = hasCmsMinWithdrawal
      ? authoritativeMinWithdrawal
      : Math.max(1000, Number(walletRow.minimum_withdrawal) || authoritativeMinWithdrawal);
    const currentBalance = Number(walletRow.balance) || 0;

    if (currentBalance < effectiveMin) {
      return NextResponse.json(
        {
          success: false,
          error: `Saldo Anda belum mencapai batas minimal penarikan (Rp${effectiveMin.toLocaleString("id-ID")}).`,
        },
        { status: 400 }
      );
    }

    if (rawAmount < effectiveMin || rawAmount > currentBalance) {
      return NextResponse.json(
        {
          success: false,
          error:
            rawAmount < effectiveMin
              ? `Minimal penarikan saldo adalah Rp${effectiveMin.toLocaleString("id-ID")}.`
              : "Saldo tidak mencukupi untuk nominal penarikan tersebut.",
        },
        { status: 400 }
      );
    }

    const netAmount = Math.max(0, rawAmount - danaTax);
    if (netAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Nominal bersih harus lebih besar dari biaya admin." },
        { status: 400 }
      );
    }

    if (!isDanaConfigured()) {
      return NextResponse.json(
        {
          success: false,
          error: "Layanan verifikasi API DANA belum dikonfigurasi pada environment server.",
        },
        { status: 503 }
      );
    }

    const inquiry = await inquireDanaAccount({
      phoneNumber: phoneCheck.cleaned,
      amountIdr: netAmount,
    });

    if (!inquiry.ok) {
      return NextResponse.json(
        {
          success: false,
          code: inquiry.responseCode,
          error: inquiry.friendlyError || "Nomor DANA tidak ditemukan atau tidak aktif.",
        },
        { status: 400 }
      );
    }

    if (inquiry.maxAmountIdr > 0 && netAmount > inquiry.maxAmountIdr) {
      return NextResponse.json(
        {
          success: false,
          code: "EXCEEDS_MAX_AMOUNT",
          error: `Nominal melebihi sisa batas saldo akun DANA tujuan (maksimal Rp${inquiry.maxAmountIdr.toLocaleString("id-ID")}).`,
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        customerName: maskCustomerName(inquiry.customerName),
        customerNumber: inquiry.customerNumber,
        accountNumber: phoneCheck.cleaned,
        amount: rawAmount,
        taxFee: danaTax,
        netAmount,
        maxAmount: inquiry.maxAmountIdr,
        autoDisburse: rawAmount <= AUTO_DISBURSE_MAX_AMOUNT,
        autoDisburseMaxAmount: AUTO_DISBURSE_MAX_AMOUNT,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorMessage(err, "Gagal memeriksa akun DANA.") },
      { status: 500 }
    );
  }
}
