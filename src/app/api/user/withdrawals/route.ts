import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimitPersistent, getClientIp } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { sanitizeErrorMessage } from "@/lib/security";
import { executeUserWithdrawal } from "@/lib/dana/execute-withdrawal";
import { logUserActivity, maskDanaDestination } from "@/lib/security/activity-logger";

export const dynamic = "force-dynamic";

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

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const country = req.headers.get("cf-ipcountry") || null;
  const userAgent = req.headers.get("user-agent") || null;

  const csrf = validateCsrf(req, { requireOrigin: true });
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const ipRate = await checkRateLimitPersistent(
    req,
    { maxRequests: 8, windowMs: 60_000 },
    "user_withdrawal_ip"
  );
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak percobaan penarikan. Silakan tunggu sebentar." },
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
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Payload penarikan tidak valid." },
        { status: 400 }
      );
    }

    const res = await executeUserWithdrawal({
      userId: user.id,
      userEmail: user.email,
      bannedUntil: user.banned_until,
      method: body.method,
      accountNumber: body.accountNumber,
      amount: body.amount,
      clientIp,
      country,
      userAgent,
    });

    if (res.payload?.success) {
      await logUserActivity({
        event: "WITHDRAWAL_REQUESTED",
        actorId: user.id,
        actorEmail: user.email || null,
        targetId: typeof res.payload.id === "string" ? res.payload.id : null,
        targetType: "withdrawal",
        ip: clientIp,
        country,
        userAgent,
        details: {
          withdrawal_id: res.payload.id || null,
          amount: Number(body.amount) || 0,
          method: String(body.method || "DANA"),
          destination_masked: maskDanaDestination(body.accountNumber),
          status: res.payload.status || null,
        },
      });
    }

    return NextResponse.json(res.payload, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorMessage(err, "Gagal memproses penarikan saldo.") },
      { status: 500 }
    );
  }
}
