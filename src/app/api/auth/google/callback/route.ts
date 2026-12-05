import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminConfig, readServerEnv } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/security/rate-limiter";
import { logUserActivity } from "@/lib/security/activity-logger";
import { setSessionCookies } from "@/lib/security/session-cookies";

export const dynamic = "force-dynamic";

function timingSafeStateEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const searchParams = req.nextUrl.searchParams;

  const oauthError = searchParams.get("error");
  if (oauthError) {
    const errDesc = searchParams.get("error_description") || oauthError;
    return NextResponse.redirect(
      `${origin}/?error=${encodeURIComponent(errDesc)}`
    );
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const storedState = req.cookies.get("g_oauth_state")?.value;

  if (!code || !state || !storedState || !timingSafeStateEqual(state, storedState)) {
    return NextResponse.redirect(
      `${origin}/?error=${encodeURIComponent("Sesi otentikasi Google tidak valid atau kedaluwarsa. Silakan coba lagi.")}`
    );
  }

  const googleClientId = readServerEnv("GOOGLE_CLIENT_ID");
  const googleClientSecret = readServerEnv("GOOGLE_CLIENT_SECRET");
  if (!googleClientId || !googleClientSecret) {
    return NextResponse.redirect(
      `${origin}/?error=${encodeURIComponent("Konfigurasi Google OAuth server belum lengkap.")}`
    );
  }

  try {
    const redirectUri = `${origin}/api/auth/google/callback`;

    // 1. Exchange authorization code with Google for id_token
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: googleClientId,
        client_secret: googleClientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenJson: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson?.id_token) {
      const msg =
        tokenJson?.error_description ||
        tokenJson?.error ||
        "Gagal menukar kode otorisasi Google.";
      return NextResponse.redirect(
        `${origin}/?error=${encodeURIComponent(msg)}`
      );
    }

    // 2. Sign in to Supabase Auth using the verified Google id_token
    const { supabaseUrl, apiKey, anonKey } = getSupabaseAdminConfig();
    const supabaseApiKey = anonKey || apiKey;

    const sbRes = await fetch(
      `${supabaseUrl}/auth/v1/token?grant_type=id_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseApiKey,
        },
        body: JSON.stringify({
          provider: "google",
          id_token: tokenJson.id_token,
        }),
      }
    );

    const sbJson: any = await sbRes.json();
    if (!sbRes.ok || !sbJson?.access_token || !sbJson?.refresh_token) {
      const msg =
        sbJson?.error_description ||
        sbJson?.msg ||
        sbJson?.error ||
        "Gagal memverifikasi akun Google di Supabase.";
      return NextResponse.redirect(
        `${origin}/?error=${encodeURIComponent(msg)}`
      );
    }

    // 3. Issue HttpOnly session cookies for ALL authenticated users and redirect cleanly (NO tokens in URL hash)
    const isHttps = origin.startsWith("https://");
    const response = NextResponse.redirect(`${origin}/auth/callback`);

    // Clear temporary CSRF state cookie
    response.cookies.set("g_oauth_state", "", {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    setSessionCookies(
      response,
      {
        accessToken: String(sbJson.access_token),
        refreshToken: String(sbJson.refresh_token),
        expiresIn: typeof sbJson.expires_in === "number" ? sbJson.expires_in : undefined,
      },
      isHttps,
      req.headers.get("host") || req.nextUrl.hostname
    );

    const userEmail = (sbJson?.user?.email || "").toLowerCase().trim();

    await logUserActivity({
      event: "LOGIN_SUCCESS",
      actorId: sbJson?.user?.id || null,
      actorEmail: userEmail || null,
      targetId: sbJson?.user?.id || null,
      targetType: "user",
      ip: getClientIp(req),
      country: req.headers.get("cf-ipcountry") || null,
      userAgent: req.headers.get("user-agent") || null,
      details: { provider: "google" },
    });

    return response;
  } catch (err: any) {
    console.error("[Google OAuth Callback Error]", err);
    return NextResponse.redirect(
      `${origin}/?error=${encodeURIComponent("Terjadi kendala saat menghubungkan akun Google.")}`
    );
  }
}
