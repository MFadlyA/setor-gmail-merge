import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminConfig, supabaseAdmin } from "@/lib/supabase/admin";
import { isUserBanned, verifyIsAdmin } from "@/lib/auth-helpers";
import { validateCsrf } from "@/lib/security/csrf";
import { checkRateLimitPersistent, getClientIp, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  ACCESS_TOKEN_COOKIE,
  LEGACY_AUTH_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearSessionCookies,
  isSecureRequest,
  refreshSupabaseSession,
  setSessionCookies,
} from "@/lib/security/session-cookies";

export const dynamic = "force-dynamic";

function toPublicUser(user: {
  id: string;
  email?: string | null;
  created_at?: string;
  user_metadata?: Record<string, unknown>;
}) {
  return {
    id: user.id,
    email: user.email || null,
    created_at: user.created_at || null,
    user_metadata: user.user_metadata || {},
  };
}

/**
 * GET /api/auth/session
 * Resolves the active session strictly from HttpOnly cookies (`sb-access-token` / `sb-refresh-token`).
 * Automatically refreshes expired access tokens server-side. NEVER exposes `refresh_token` in JSON.
 */
export async function GET(req: NextRequest) {
  const isHttps = isSecureRequest(req.nextUrl.protocol);
  const accessToken =
    req.cookies.get(ACCESS_TOKEN_COOKIE)?.value ||
    req.cookies.get(LEGACY_AUTH_COOKIE)?.value ||
    null;
  const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value || null;

  if (accessToken) {
    try {
      const { data, error } = await supabaseAdmin.auth.getUser(accessToken);
      if (!error && data?.user) {
        if (isUserBanned((data.user as { banned_until?: string | null }).banned_until)) {
          const bannedRes = NextResponse.json(
            { authenticated: false, user: null, accessToken: null },
            { headers: { "Cache-Control": "private, no-store" } }
          );
          clearSessionCookies(bannedRes, isHttps, req.headers.get("host") || req.nextUrl.hostname);
          return bannedRes;
        }
        return NextResponse.json(
          {
            authenticated: true,
            user: toPublicUser(data.user),
            accessToken,
          },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }
    } catch {
      // Fall through to refresh token check
    }
  }

  if (refreshToken) {
    const refreshed = await refreshSupabaseSession(refreshToken);
    if (refreshed.ok && refreshed.accessToken && refreshed.refreshToken && refreshed.user) {
      const res = NextResponse.json(
        {
          authenticated: true,
          user: toPublicUser(refreshed.user),
          accessToken: refreshed.accessToken,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
      setSessionCookies(
        res,
        {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresIn: refreshed.expiresIn,
        },
        isHttps,
        req.headers.get("host") || req.nextUrl.hostname
      );
      return res;
    }
  }

  const unauthRes = NextResponse.json(
    { authenticated: false, user: null, accessToken: null },
    { headers: { "Cache-Control": "private, no-store" } }
  );
  if (accessToken || refreshToken) {
    clearSessionCookies(unauthRes, isHttps, req.headers.get("host") || req.nextUrl.hostname);
  }
  return unauthRes;
}

/**
 * POST /api/auth/session
 * Establishes HttpOnly session cookies server-side for:
 *  - Google One-Tap (`provider: "google_id_token"`, `idToken`)
 *  - Recovery/PKCE token sync (`action: "sync_tokens"`, `accessToken`, `refreshToken`)
 * NEVER returns `refresh_token` in JSON.
 */
export async function POST(req: NextRequest) {
  if (!validateCsrf(req).valid) {
    return NextResponse.json(
      { success: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const rate = await checkRateLimitPersistent(req, RATE_LIMITS.AUTH, "session_exchange");
  if (!rate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak percobaan login. Silakan tunggu sebentar." },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "Payload sesi tidak valid." },
      { status: 400 }
    );
  }

  const isHttps = isSecureRequest(req.nextUrl.protocol);
  const clientIp = getClientIp(req);
  const country = req.headers.get("cf-ipcountry") || null;
  const userAgent = req.headers.get("user-agent") || null;

  // Flow 1: Google One-Tap ID token exchange (server-side)
  if (body.provider === "google_id_token" && typeof body.idToken === "string" && body.idToken.trim()) {
    try {
      const { supabaseUrl, anonKey, apiKey } = getSupabaseAdminConfig();
      const key = anonKey || apiKey;
      if (!key || key === "placeholder-key") {
        return NextResponse.json(
          { success: false, error: "Layanan autentikasi belum tersedia." },
          { status: 503 }
        );
      }

      const sbRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=id_token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: key,
        },
        body: JSON.stringify({
          provider: "google",
          id_token: body.idToken.trim(),
        }),
      });

      const sbJson: any = await sbRes.json().catch(() => null);
      if (!sbRes.ok || !sbJson?.access_token || !sbJson?.refresh_token || !sbJson?.user?.id) {
        const msg =
          sbJson?.error_description ||
          sbJson?.msg ||
          sbJson?.error ||
          "Gagal memverifikasi akun Google.";
        return NextResponse.json({ success: false, error: msg }, { status: 401 });
      }

      if (isUserBanned(sbJson.user?.banned_until)) {
        return NextResponse.json(
          { success: false, error: "Akun Anda sedang ditangguhkan." },
          { status: 403 }
        );
      }

      const userEmail = typeof sbJson.user.email === "string" ? sbJson.user.email : null;
      const { isAdmin } = await verifyIsAdmin(String(sbJson.user.id), userEmail);

      await logUserActivity({
        event: "LOGIN_SUCCESS",
        actorId: String(sbJson.user.id),
        actorEmail: userEmail,
        targetId: String(sbJson.user.id),
        targetType: "user",
        ip: clientIp,
        country,
        userAgent,
        details: { provider: "google_onetap" },
      });

      const res = NextResponse.json(
        {
          success: true,
          user: toPublicUser(sbJson.user),
          isAdmin,
          accessToken: String(sbJson.access_token),
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
      setSessionCookies(
        res,
        {
          accessToken: String(sbJson.access_token),
          refreshToken: String(sbJson.refresh_token),
          expiresIn: typeof sbJson.expires_in === "number" ? sbJson.expires_in : undefined,
        },
        isHttps,
        req.headers.get("host") || req.nextUrl.hostname
      );
      return res;
    } catch {
      return NextResponse.json(
        { success: false, error: "Layanan autentikasi Google tidak dapat dihubungi." },
        { status: 503 }
      );
    }
  }

  // Flow 2: Verify externally-issued tokens (e.g. Supabase recovery / PKCE callback) and bind to HttpOnly cookies
  if (
    body.action === "sync_tokens" &&
    typeof body.accessToken === "string" &&
    body.accessToken.trim()
  ) {
    const accessToken = body.accessToken.trim();
    const refreshToken =
      typeof body.refreshToken === "string" && body.refreshToken.trim()
        ? body.refreshToken.trim()
        : null;

    const { data, error } = await supabaseAdmin.auth.getUser(accessToken);
    if (error || !data?.user) {
      return NextResponse.json(
        { success: false, error: "Token sesi tidak valid atau telah kedaluwarsa." },
        { status: 401 }
      );
    }

    if (isUserBanned((data.user as { banned_until?: string | null }).banned_until)) {
      return NextResponse.json(
        { success: false, error: "Akun Anda sedang ditangguhkan." },
        { status: 403 }
      );
    }

    const { isAdmin } = await verifyIsAdmin(data.user.id, data.user.email || null);

    const res = NextResponse.json(
      {
        success: true,
        user: toPublicUser(data.user),
        isAdmin,
        accessToken,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
    setSessionCookies(
      res,
      { accessToken, refreshToken },
      isHttps,
      req.headers.get("host") || req.nextUrl.hostname
    );
    return res;
  }

  return NextResponse.json(
    { success: false, error: "Aksi sesi tidak dikenali." },
    { status: 400 }
  );
}
