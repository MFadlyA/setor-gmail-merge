import { NextRequest, NextResponse } from "next/server";
import { getAdminEmails as getWhitelistedAdminEmails } from "@/lib/admin-whitelist";
import { getSupabaseAdminConfig } from "@/lib/supabase/admin";
import { checkRateLimitByKey, getClientIp } from "@/lib/security/rate-limiter";
import { logAuditEvent } from "@/lib/security/audit-logger";
import {
  ACCESS_TOKEN_COOKIE,
  LEGACY_AUTH_COOKIE,
  REFRESH_TOKEN_COOKIE,
  isSecureRequest,
  refreshSupabaseSession,
  setSessionCookies,
} from "@/lib/security/session-cookies";
import {
  VAULT_SESSION_COOKIE,
  verifyVaultSessionToken,
} from "@/lib/security/vault-auth";

function getAdminEmails(): Set<string> {
  return new Set(getWhitelistedAdminEmails());
}

function isVulnerabilityScanPath(pathname: string): boolean {
  return /^\/(?:\.env(?:\..+)?|\.git(?:\/|$)|wp-admin(?:\/|$)|wp-login\.php|xmlrpc\.php|phpmyadmin(?:\/|$)|phpinfo\.php|vendor\/phpunit|actuator(?:\/|$)|server-status|config\.php)/i.test(
    pathname
  );
}

const isDev = process.env.NODE_ENV === "development";

function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64");
}

function buildCsp(allowTelegramFrame: boolean, nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ""} https://accounts.google.com https://apis.google.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://telegram.org https://oauth.telegram.org`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: https://*.supabase.co https://lh3.googleusercontent.com https://avatars.githubusercontent.com https://images.unsplash.com https://cdn.jsdelivr.net",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://accounts.google.com https://oauth2.googleapis.com https://cloudflareinsights.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://telegram.org https://oauth.telegram.org",
    "frame-src 'self' https://accounts.google.com https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com https://oauth.telegram.org https://telegram.org",
    "media-src 'self' https: blob:",
    allowTelegramFrame
      ? "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
      : "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

function applySecurityHeaders(
  response: NextResponse,
  allowTelegramFrame = false,
  nonce = generateCspNonce()
): NextResponse {
  response.headers.set("Content-Security-Policy", buildCsp(allowTelegramFrame, nonce));
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=31536000; includeSubDomains; preload"
  );
  if (!allowTelegramFrame) {
    response.headers.set("X-Frame-Options", "DENY");
  } else {
    response.headers.delete("X-Frame-Options");
  }
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-XSS-Protection", "0");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), browsing-topics=()"
  );
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  response.headers.set("X-Permitted-Cross-Domain-Policies", "none");
  return response;
}

function extractToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7).trim();
  }

  const directCookie =
    req.cookies.get(ACCESS_TOKEN_COOKIE)?.value ||
    req.cookies.get(LEGACY_AUTH_COOKIE)?.value;
  if (directCookie) return directCookie;

  for (const cookie of req.cookies.getAll()) {
    if (cookie.name.startsWith("sb-") && cookie.name.endsWith("-auth-token")) {
      try {
        const parsed = JSON.parse(decodeURIComponent(cookie.value));
        if (Array.isArray(parsed) && parsed[0]) return parsed[0];
        if (parsed?.access_token) return parsed.access_token;
      } catch {
        if (cookie.value) return cookie.value;
      }
    }
  }

  return null;
}

/**
 * Cryptographically verifies the JWT via Supabase Auth (/auth/v1/user) on every request (no cache).
 * NEVER trusts unverified base64 JWT payloads or user-writable user_metadata.role.
 */
async function verifyTokenWithSupabase(
  token: string
): Promise<{ valid: boolean; email?: string; expired?: boolean }> {
  try {
    const { supabaseUrl, anonKey, apiKey } = getSupabaseAdminConfig();
    const key = anonKey || apiKey;
    if (!key || key === "placeholder-key") {
      return { valid: false };
    }

    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return { valid: false, expired: res.status === 401 };
    }

    const userJson: any = await res.json();
    const email = String(userJson?.email || "").toLowerCase().trim();
    if (!email) {
      return { valid: false };
    }

    if (
      userJson?.banned_until &&
      new Date(userJson.banned_until).getTime() > Date.now()
    ) {
      return { valid: false };
    }

    return { valid: true, email };
  } catch {
    return { valid: false };
  }
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Block & silently record vulnerability scanner probes (.env, .git, wp-admin, etc.) for daily summary
  if (isVulnerabilityScanPath(pathname)) {
    const ip = getClientIp(req);
    const logQuota = checkRateLimitByKey(`scan_probe_log:${ip}`, {
      maxRequests: 5,
      windowMs: 60_000,
    });
    if (logQuota.success) {
      void logAuditEvent({
        event: "SCAN_PROBE_BLOCKED",
        severity: "INFO",
        ip,
        country: req.headers.get("cf-ipcountry") || null,
        details: { path: pathname.slice(0, 120) },
      });
    }
    return applySecurityHeaders(new NextResponse("Not Found", { status: 404 }));
  }

  // Enforce canonical www host on public/UI routes without interrupting /api/* webhooks
  const rawHost = (req.headers.get("host") || req.nextUrl.hostname || "")
    .toLowerCase()
    .replace(/:\d+$/, "");
  if (rawHost === "setorgmail.com" && !pathname.startsWith("/api/")) {
    const canonicalUrl = new URL(
      `${pathname}${req.nextUrl.search}`,
      "https://www.setorgmail.com"
    );
    const status = req.method === "GET" || req.method === "HEAD" ? 301 : 308;
    return applySecurityHeaders(NextResponse.redirect(canonicalUrl, status));
  }

  // checker.setorgmail.com serves the Gmail Live Checker at its root:
  // rewrite "/" to "/checker" (query string preserved). Other paths on the
  // subdomain behave exactly as on the main site.
  const isCheckerHost = rawHost === "checker.setorgmail.com";
  const checkerRootUrl =
    isCheckerHost && pathname === "/" ? req.nextUrl.clone() : null;
  if (checkerRootUrl) checkerRootUrl.pathname = "/checker";

  // 2fa.setorgmail.com serves Winter 2FA at its root, mirroring checker:
  // rewrite "/" to "/2fa" (query string preserved). Other paths on the
  // subdomain behave exactly as on the main site.
  const isTwoFaHost = rawHost === "2fa.setorgmail.com";
  const twoFaRootUrl =
    isTwoFaHost && pathname === "/" ? req.nextUrl.clone() : null;
  if (twoFaRootUrl) twoFaRootUrl.pathname = "/2fa";

  // Redirect /login (and /admin/login) on subdomains to canonical www.setorgmail.com/login
  // so Cloudflare Turnstile, Google OAuth, and Telegram Login always run on the registered host.
  if (
    (isCheckerHost || isTwoFaHost) &&
    (pathname === "/login" ||
      pathname.startsWith("/login/") ||
      pathname === "/admin/login" ||
      pathname.startsWith("/admin/login/"))
  ) {
    const canonicalLogin = new URL(
      `/login${req.nextUrl.search}`,
      "https://www.setorgmail.com"
    );
    return applySecurityHeaders(NextResponse.redirect(canonicalLogin, 307));
  }

  // Redirect legacy /admin/login directly to standard /login
  if (pathname === "/admin/login" || pathname.startsWith("/admin/login")) {
    const loginUrl = new URL("/login", req.url);
    const err = req.nextUrl.searchParams.get("error");
    if (err) loginUrl.searchParams.set("error", err);
    return applySecurityHeaders(NextResponse.redirect(loginUrl));
  }

  const isHttps = isSecureRequest(req.nextUrl.protocol);
  let refreshedSession: { accessToken: string; refreshToken: string; expiresIn?: number } | null = null;

  // 1. Check if the route is an Admin UI or Admin API route
  // Note: /2fa (and 2fa.setorgmail.com root) renders an empty client lock-screen shell
  // so an unauthenticated admin can unlock via the encrypted Vault password button;
  // all actual 2FA data is served strictly by /api/admin/totp-accounts (requires Admin JWT or signed Vault session).
  const isAdminUiRoute = pathname.startsWith("/admin");
  const isAdminApiRoute = pathname.startsWith("/api/admin");
  const isTotpVaultApiRoute = pathname === "/api/admin/totp-accounts";

  if (isAdminUiRoute || isAdminApiRoute) {
    // Allow signed host-only Vault session cookie exclusively for /api/admin/totp-accounts
    const hasValidVaultSession = isTotpVaultApiRoute
      ? await verifyVaultSessionToken(req.cookies.get(VAULT_SESSION_COOKIE)?.value)
      : false;

    // Whitelist public admin routes (auth callback)
    const isPublicAdminRoute =
      pathname === "/admin/auth/callback" ||
      pathname.startsWith("/admin/auth/callback") ||
      hasValidVaultSession;

    if (!isPublicAdminRoute) {
      let token = extractToken(req);
      let verified: { valid: boolean; email?: string; expired?: boolean } = { valid: false };

      if (token) {
        verified = await verifyTokenWithSupabase(token);
      }

      // If access token is missing or expired, transparently refresh via HttpOnly refresh cookie
      if (!verified.valid) {
        const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value || null;
        if (refreshToken) {
          const refreshed = await refreshSupabaseSession(refreshToken);
          if (refreshed.ok && refreshed.accessToken && refreshed.refreshToken && refreshed.user?.email) {
            token = refreshed.accessToken;
            refreshedSession = {
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken,
              expiresIn: refreshed.expiresIn,
            };
            verified = {
              valid: true,
              email: refreshed.user.email.toLowerCase().trim(),
            };
          }
        }
      }

      // No valid token even after refresh attempt
      if (!token) {
        if (isAdminApiRoute) {
          const res = NextResponse.json(
            {
              success: false,
              error: "Akses ditolak: Token autentikasi tidak ditemukan.",
            },
            { status: 401 }
          );
          return applySecurityHeaders(res);
        }

        const loginUrl = new URL("/login", isTwoFaHost ? "https://www.setorgmail.com" : req.url);
        loginUrl.searchParams.set("error", "unauthorized");
        const res = NextResponse.redirect(loginUrl);
        return applySecurityHeaders(res);
      }

      // Strictly enforce admin email whitelist
      const adminEmails = getAdminEmails();
      const isAuthorized =
        verified.valid && Boolean(verified.email && adminEmails.has(verified.email));

      if (!isAuthorized) {
        const isUnauthenticated = !verified.valid;
        if (isAdminApiRoute) {
          const res = NextResponse.json(
            {
              success: false,
              error: isUnauthenticated
                ? "Akses ditolak: Sesi Anda tidak valid atau telah kedaluwarsa. Silakan login kembali."
                : "Akses ditolak: Anda tidak memiliki hak akses Administrator.",
            },
            { status: isUnauthenticated ? 401 : 403 }
          );
          return applySecurityHeaders(res);
        }

        const loginUrl = new URL("/login", isTwoFaHost ? "https://www.setorgmail.com" : req.url);
        loginUrl.searchParams.set("error", isUnauthenticated ? "unauthorized" : "not_admin");
        const res = NextResponse.redirect(loginUrl);
        return applySecurityHeaders(res);
      }
    }
  } else if (
    !pathname.startsWith("/api/auth/") &&
    !req.cookies.get(ACCESS_TOKEN_COOKIE)?.value &&
    req.cookies.get(REFRESH_TOKEN_COOKIE)?.value
  ) {
    // Transparently refresh expired access token cookie on non-admin routes when refresh cookie is present
    const refreshed = await refreshSupabaseSession(req.cookies.get(REFRESH_TOKEN_COOKIE)!.value);
    if (refreshed.ok && refreshed.accessToken && refreshed.refreshToken) {
      refreshedSession = {
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresIn: refreshed.expiresIn,
      };
    }
  }

  // 2. Normal progression with per-request CSP nonce propagated to Next.js SSR & outgoing headers
  const isTelegramMiniApp = pathname.startsWith("/telegram/");
  const nonce = generateCspNonce();
  const cspHeader = buildCsp(isTelegramMiniApp, nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);
  if (refreshedSession) {
    requestHeaders.set("authorization", `Bearer ${refreshedSession.accessToken}`);
  }

  const subdomainRootUrl = checkerRootUrl ?? twoFaRootUrl;
  const response = subdomainRootUrl
    ? NextResponse.rewrite(subdomainRootUrl, {
      request: {
        headers: requestHeaders,
      },
    })
    : NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  if (refreshedSession) {
    setSessionCookies(response, refreshedSession, isHttps, rawHost);
  }
  return applySecurityHeaders(response, isTelegramMiniApp, nonce);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap\\.xml|robots\\.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm|ico)$).*)",
  ],
};
