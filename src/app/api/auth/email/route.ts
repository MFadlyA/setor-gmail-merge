import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminConfig } from "@/lib/supabase/admin";
import { checkRateLimitPersistent, getClientIp, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { isKnownAdminEmail } from "@/lib/admin-whitelist";
import { logUserActivity } from "@/lib/security/activity-logger";
import { isSecureRequest, setSessionCookies } from "@/lib/security/session-cookies";

const reject = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  if (!validateCsrf(req).valid)
    return reject("Validasi keamanan permintaan gagal.", 403);
  if (!(await checkRateLimitPersistent(req, RATE_LIMITS.AUTH, "email_auth")).success)
    return reject("Terlalu banyak percobaan. Coba lagi sebentar.", 429);
  const body = await req.json().catch(() => null);
  const { action, email, password, name, token } = body || {};
  if (!["login", "register"].includes(action) || typeof email !== "string" || typeof password !== "string" ||
    !email.trim() || !password || (action === "register" && (typeof name !== "string" || !name.trim())))
    return reject("Lengkapi data akun.", 400);
  const turnstile = await verifyTurnstileToken({
    token,
    expectedAction: action,
    expectedHostname: req.nextUrl.hostname,
  });
  if (!turnstile.ok) {
    return reject(turnstile.error || "Verifikasi gagal.", turnstile.status || 403);
  }
  try {
    if (isKnownAdminEmail(email)) return reject("Akun administrator wajib masuk melalui Google.", 403);

    const { supabaseUrl, anonKey } = getSupabaseAdminConfig();
    const publicKey = anonKey || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!publicKey) return reject("Layanan autentikasi belum tersedia.", 503);
    const auth = createClient(supabaseUrl, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
    const credentials = { email: email.trim(), password };
    const { data, error } = action === "login"
      ? await auth.signInWithPassword(credentials)
      : await auth.signUp({ ...credentials, options: { data: { name: name.trim() } } });
    if (error) return reject(error.message, error.status || 400);
    const session = data.session;
    if (!session && action === "login") return reject("Sesi masuk tidak tersedia.", 401);
    if (session) {
      await logUserActivity({
        event: "LOGIN_SUCCESS",
        actorId: data.user?.id || null,
        actorEmail: data.user?.email || email.trim().toLowerCase(),
        targetId: data.user?.id || null,
        targetType: "user",
        ip: getClientIp(req),
        country: req.headers.get("cf-ipcountry") || null,
        userAgent: req.headers.get("user-agent") || null,
        details: { provider: "email", action },
      });
    }
    const res = NextResponse.json(
      {
        authenticated: Boolean(session),
        user: data.user
          ? {
            id: data.user.id,
            email: data.user.email || null,
          }
          : null,
        accessToken: session ? session.access_token : null,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );

    if (session) {
      setSessionCookies(
        res,
        {
          accessToken: session.access_token,
          refreshToken: session.refresh_token,
          expiresIn: session.expires_in,
        },
        isSecureRequest(req.nextUrl.protocol),
        req.headers.get("host") || req.nextUrl.hostname
      );
    }

    return res;
  } catch {
    return reject("Layanan autentikasi tidak dapat dihubungi. Coba lagi.", 503);
  }
}
