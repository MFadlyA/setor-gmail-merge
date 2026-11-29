import { NextRequest, NextResponse } from "next/server";
import { validateCsrf } from "@/lib/security/csrf";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/security/rate-limiter";
import { logUserActivity } from "@/lib/security/activity-logger";

export const dynamic = "force-dynamic";

function extractOptionalToken(req: NextRequest): string | null {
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

  const isHttps = req.nextUrl.protocol === "https:";
  const res = NextResponse.json({ success: true });

  res.cookies.set("sb-access-token", "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  res.cookies.set("sb-auth-token", "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return res;
}
