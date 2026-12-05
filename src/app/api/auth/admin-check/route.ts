import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyIsAdmin } from "@/lib/auth-helpers";
import { checkRateLimitPersistent, getClientIp, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { trackAndAlertAdminLoginFailure } from "@/lib/telegram-bot/anomalies";
import {
  ACCESS_TOKEN_COOKIE,
  LEGACY_AUTH_COOKIE,
  REFRESH_TOKEN_COOKIE,
  isSecureRequest,
  refreshSupabaseSession,
  setSessionCookies,
} from "@/lib/security/session-cookies";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const country = req.headers.get("cf-ipcountry") || null;
  const userAgent = req.headers.get("user-agent") || null;

  // 0. CSRF Validation
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { isAdmin: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  // 1. Rate Limiting Protection (anti-brute force / credential stuffing)
  const rateLimit = await checkRateLimitPersistent(req, RATE_LIMITS.AUTH, "auth_check");
  if (!rateLimit.success) {
    await logAuditEvent({
      event: "RATE_LIMIT_EXCEEDED",
      severity: "WARNING",
      ip: clientIp,
      country,
      userAgent,
      details: { route: "/api/auth/admin-check" },
    });

    const res = NextResponse.json(
      { isAdmin: false, error: "Terlalu banyak percobaan autentikasi. Tunggu sebentar." },
      { status: 429 }
    );
    res.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return res;
  }

  try {
    // 2. Extract JWT Token from Authorization header or HttpOnly cookie
    let token: string | null = null;
    const authHeader = req.headers.get("authorization");

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.replace("Bearer ", "").trim();
    }

    if (!token) {
      token =
        req.cookies.get(ACCESS_TOKEN_COOKIE)?.value ||
        req.cookies.get(LEGACY_AUTH_COOKIE)?.value ||
        null;
    }

    let refreshedTokens: { accessToken: string; refreshToken: string; expiresIn?: number } | null = null;
    let authUser: { id: string; email?: string | null } | null = null;

    if (token) {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (!error && data?.user) {
        authUser = data.user;
      }
    }

    // Fallback: transparently refresh expired access token via HttpOnly refresh cookie
    if (!authUser) {
      const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value || null;
      if (refreshToken) {
        const refreshed = await refreshSupabaseSession(refreshToken);
        if (refreshed.ok && refreshed.accessToken && refreshed.refreshToken && refreshed.user) {
          token = refreshed.accessToken;
          authUser = refreshed.user;
          refreshedTokens = {
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken,
            expiresIn: refreshed.expiresIn,
          };
        }
      }
    }

    if (!token) {
      return NextResponse.json(
        { isAdmin: false, error: "Token autentikasi tidak ditemukan" },
        { status: 401 }
      );
    }

    if (!authUser) {
      trackAndAlertAdminLoginFailure(clientIp);
      await logAuditEvent({
        event: "AUTH_FAILED",
        severity: "WARNING",
        ip: clientIp,
        country,
        userAgent,
        details: { error: "Invalid or expired session token" },
      });

      return NextResponse.json(
        { isAdmin: false, error: "Sesi tidak valid atau telah kedaluwarsa" },
        { status: 401 }
      );
    }

    const userEmail = authUser.email || null;

    // 4. Verify admin status
    const { isAdmin, profile } = await verifyIsAdmin(authUser.id, userEmail);

    if (isAdmin) {
      await logAuditEvent({
        event: "AUTH_SUCCESS",
        severity: "INFO",
        actorId: authUser.id,
        actorEmail: userEmail,
        ip: clientIp,
        country,
        userAgent,
      });
    }

    const response = NextResponse.json(
      {
        isAdmin,
        profile: profile || null,
        email: userEmail,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );

    const isHttps = isSecureRequest(req.nextUrl.protocol);
    const reqHost = req.headers.get("host") || req.nextUrl.hostname;
    if (refreshedTokens) {
      setSessionCookies(response, refreshedTokens, isHttps, reqHost);
    } else if (isAdmin) {
      const existingRefresh = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value || null;
      setSessionCookies(
        response,
        { accessToken: token, refreshToken: existingRefresh },
        isHttps,
        reqHost
      );
    }

    return response;
  } catch (err: any) {
    console.error("Admin check API error:", err);
    return NextResponse.json(
      { isAdmin: false, error: "Terjadi kesalahan internal pada server" },
      { status: 500 }
    );
  }
}
