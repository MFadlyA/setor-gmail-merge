import { NextRequest, NextResponse } from "next/server";
import { validateCsrf } from "@/lib/security/csrf";
import { checkRateLimitPersistent, getClientIp } from "@/lib/security/rate-limiter";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { isSecureRequest } from "@/lib/security/session-cookies";
import {
  clearVaultSessionCookie,
  createVaultSessionToken,
  isVaultPasswordConfigured,
  setVaultSessionCookie,
  verifyVaultPassword,
} from "@/lib/security/vault-auth";

export const dynamic = "force-dynamic";

const VAULT_RATE_LIMIT = {
  maxRequests: 5,
  windowMs: 15 * 60 * 1000, // 5 attempts per 15 minutes per IP
};

export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req, { requireOrigin: true });
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = getClientIp(req);
  const country = req.headers.get("cf-ipcountry") || null;
  const userAgent = req.headers.get("user-agent") || null;

  const rate = await checkRateLimitPersistent(req, VAULT_RATE_LIMIT, "vault_unlock");
  if (!rate.success) {
    return NextResponse.json(
      {
        success: false,
        error: "Terlalu banyak percobaan gagal. Silakan tunggu 15 menit lalu coba lagi.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  if (!isVaultPasswordConfigured()) {
    return NextResponse.json(
      { success: false, error: "Password vault belum dikonfigurasi di server." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const password = typeof body?.password === "string" ? body.password : "";

    const valid = await verifyVaultPassword(password);
    if (!valid) {
      await logAuditEvent({
        event: "AUTH_FAILED",
        severity: "WARNING",
        ip: clientIp,
        country,
        userAgent,
        details: { action: "VAULT_UNLOCK_FAILED" },
      });

      return NextResponse.json(
        { success: false, error: "Password vault salah." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const token = await createVaultSessionToken();
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Gagal membuat sesi vault." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    await logAuditEvent({
      event: "AUTH_SUCCESS",
      severity: "INFO",
      actorEmail: "vault-unlock",
      ip: clientIp,
      country,
      userAgent,
      details: { action: "VAULT_UNLOCK_SUCCESS" },
    });

    const isHttps = isSecureRequest(req.nextUrl.protocol);
    const res = NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
    setVaultSessionCookie(res, token, isHttps);
    return res;
  } catch {
    return NextResponse.json(
      { success: false, error: "Gagal memverifikasi password vault." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const csrf = validateCsrf(req, { requireOrigin: true });
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const isHttps = isSecureRequest(req.nextUrl.protocol);
  const res = NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "no-store" } }
  );
  clearVaultSessionCookie(res, isHttps);
  return res;
}
