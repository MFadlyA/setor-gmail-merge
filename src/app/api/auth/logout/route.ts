import { NextRequest, NextResponse } from "next/server";
import { validateCsrf } from "@/lib/security/csrf";
import { getSupabaseAdminConfig, supabaseAdmin } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/security/rate-limiter";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  ACCESS_TOKEN_COOKIE,
  LEGACY_AUTH_COOKIE,
  clearSessionCookies,
  isSecureRequest,
} from "@/lib/security/session-cookies";

export const dynamic = "force-dynamic";

function extractOptionalToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return (
    req.cookies.get(ACCESS_TOKEN_COOKIE)?.value ||
    req.cookies.get(LEGACY_AUTH_COOKIE)?.value ||
    null
  );
}

export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Validasi CSRF gagal." },
      { status: 403 }
    );
  }

  let actorId: string | null = null;
  let actorEmail: string | null = null;
  try {
    const token = extractOptionalToken(req);
    if (token) {
      const { data } = await supabaseAdmin.auth.getUser(token);
      if (data?.user) {
        actorId = data.user.id;
        actorEmail = data.user.email || null;
      }
      // Best-effort server-side session revocation in Supabase Auth
      const { supabaseUrl, anonKey, apiKey } = getSupabaseAdminConfig();
      const key = anonKey || apiKey;
      if (key && key !== "placeholder-key") {
        await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: "POST",
          headers: {
            apikey: key,
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(3000),
        }).catch(() => {});
      }
    }
  } catch {
    // non-blocking
  }

  await logUserActivity({
    event: "LOGOUT",
    actorId,
    actorEmail,
    targetId: actorId,
    targetType: "user",
    ip: getClientIp(req),
    country: req.headers.get("cf-ipcountry") || null,
    userAgent: req.headers.get("user-agent") || null,
  });

  const isHttps = isSecureRequest(req.nextUrl.protocol);
  const res = NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "private, no-store" } }
  );
  clearSessionCookies(res, isHttps, req.headers.get("host") || req.nextUrl.hostname);

  return res;
}
