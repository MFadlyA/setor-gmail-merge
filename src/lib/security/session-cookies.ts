import type { NextResponse } from "next/server";
import { getSupabaseAdminConfig } from "@/lib/supabase/admin";

export const ACCESS_TOKEN_COOKIE = "sb-access-token";
export const REFRESH_TOKEN_COOKIE = "sb-refresh-token";
export const LEGACY_AUTH_COOKIE = "sb-auth-token";

const DEFAULT_ACCESS_TTL_SECONDS = 3600;
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface SessionCookiePayload {
  accessToken: string;
  refreshToken?: string | null;
  expiresIn?: number;
}

export function isSecureRequest(urlOrProtocol: string): boolean {
  return urlOrProtocol.startsWith("https:");
}

export function setSessionCookies(
  response: NextResponse,
  session: SessionCookiePayload,
  isHttps: boolean
): void {
  const accessMaxAge =
    typeof session.expiresIn === "number" && Number.isFinite(session.expiresIn)
      ? Math.min(Math.max(Math.floor(session.expiresIn), 300), 86_400)
      : DEFAULT_ACCESS_TTL_SECONDS;

  response.cookies.set(ACCESS_TOKEN_COOKIE, session.accessToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: accessMaxAge,
  });

  if (session.refreshToken) {
    response.cookies.set(REFRESH_TOKEN_COOKIE, session.refreshToken, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      path: "/",
      maxAge: REFRESH_TTL_SECONDS,
    });
  }

  // Clear legacy cookie name if present
  response.cookies.set(LEGACY_AUTH_COOKIE, "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function clearSessionCookies(
  response: NextResponse,
  isHttps: boolean
): void {
  const expiredOpts = {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
  response.cookies.set(ACCESS_TOKEN_COOKIE, "", expiredOpts);
  response.cookies.set(REFRESH_TOKEN_COOKIE, "", expiredOpts);
  response.cookies.set(LEGACY_AUTH_COOKIE, "", expiredOpts);
}

export interface RefreshedSupabaseSession {
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: {
    id: string;
    email?: string | null;
    created_at?: string;
    banned_until?: string | null;
    user_metadata?: Record<string, unknown>;
  };
}

/**
 * Exchanges an HttpOnly refresh_token cookie with Supabase Auth for a fresh access_token + rotated refresh_token.
 */
export async function refreshSupabaseSession(
  refreshToken: string
): Promise<RefreshedSupabaseSession> {
  const cleanRefresh = refreshToken.trim();
  if (!cleanRefresh) return { ok: false };

  try {
    const { supabaseUrl, anonKey, apiKey } = getSupabaseAdminConfig();
    const key = anonKey || apiKey;
    if (!key || key === "placeholder-key") {
      return { ok: false };
    }

    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: key,
      },
      body: JSON.stringify({ refresh_token: cleanRefresh }),
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) {
      return { ok: false };
    }

    const json: any = await res.json().catch(() => null);
    if (!json?.access_token || !json?.refresh_token || !json?.user?.id) {
      return { ok: false };
    }

    const bannedUntil = json.user?.banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      return { ok: false };
    }

    return {
      ok: true,
      accessToken: String(json.access_token),
      refreshToken: String(json.refresh_token),
      expiresIn: typeof json.expires_in === "number" ? json.expires_in : DEFAULT_ACCESS_TTL_SECONDS,
      user: {
        id: String(json.user.id),
        email: typeof json.user.email === "string" ? json.user.email : null,
        created_at: typeof json.user.created_at === "string" ? json.user.created_at : undefined,
        banned_until: typeof bannedUntil === "string" ? bannedUntil : null,
        user_metadata:
          json.user.user_metadata && typeof json.user.user_metadata === "object"
            ? (json.user.user_metadata as Record<string, unknown>)
            : {},
      },
    };
  } catch {
    return { ok: false };
  }
}
