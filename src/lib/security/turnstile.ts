import { readServerEnv } from "@/lib/supabase/admin";

export interface TurnstileVerificationResult {
  ok: boolean;
  error?: string;
  status?: number;
}

/**
 * Verifies a Cloudflare Turnstile token server-side via siteverify.
 */
export async function verifyTurnstileToken(params: {
  token: unknown;
  expectedAction: string;
  expectedHostname: string;
}): Promise<TurnstileVerificationResult> {
  const { token, expectedAction, expectedHostname } = params;

  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    return {
      ok: false,
      error: "Selesaikan verifikasi Cloudflare terlebih dahulu.",
      status: 400,
    };
  }

  const secret = readServerEnv("TURNSTILE_SECRET_KEY");
  if (!secret) {
    return {
      ok: false,
      error: "Layanan verifikasi belum tersedia.",
      status: 503,
    };
  }

  try {
    const verification = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response: token.trim() }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );

    if (!verification.ok) {
      return {
        ok: false,
        error: "Cloudflare tidak dapat dihubungi. Coba lagi.",
        status: 503,
      };
    }

    const result: any = await verification.json();
    if (
      result.success !== true ||
      result.action !== expectedAction ||
      result.hostname !== expectedHostname
    ) {
      return {
        ok: false,
        error: "Verifikasi gagal atau kedaluwarsa. Silakan coba lagi.",
        status: 403,
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Layanan verifikasi tidak dapat dihubungi. Coba lagi.",
      status: 503,
    };
  }
}
