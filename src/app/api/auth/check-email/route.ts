import { NextRequest, NextResponse } from "next/server";
import { checkRateLimitPersistent } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { verifyTurnstileToken } from "@/lib/security/turnstile";

const GENERIC_SUCCESS_MESSAGE =
  "Jika alamat email terdaftar di sistem kami, tautan pemulihan akan dikirimkan.";

export async function POST(req: NextRequest) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { success: false, error: "Validasi keamanan permintaan gagal." },
        { status: 403 }
      );
    }

    const rate = await checkRateLimitPersistent(
      req,
      { maxRequests: 8, windowMs: 60_000 },
      "check_email"
    );
    if (!rate.success) {
      return NextResponse.json(
        { success: false, error: "Terlalu banyak percobaan. Silakan tunggu 1 menit." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { email, token } = await req.json().catch(() => ({}));
    if (!email || typeof email !== "string" || email.length > 120) {
      return NextResponse.json({ success: false, error: "Email wajib diisi" }, { status: 400 });
    }

    const turnstile = await verifyTurnstileToken({
      token,
      expectedAction: "forgot",
      expectedHostname: req.nextUrl.hostname,
    });
    if (!turnstile.ok) {
      return NextResponse.json(
        { success: false, error: turnstile.error || "Verifikasi gagal." },
        { status: turnstile.status || 403 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanEmail)) {
      return NextResponse.json({ success: false, error: "Format email tidak valid" }, { status: 400 });
    }

    // Anti-enumeration (R-5e): ALWAYS return an identical generic response without disclosing
    // whether the email address is registered in `profiles`.
    return NextResponse.json(
      { success: true, message: GENERIC_SUCCESS_MESSAGE },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Terjadi kesalahan sistem." },
      { status: 500 }
    );
  }
}
