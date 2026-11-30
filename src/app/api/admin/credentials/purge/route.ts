import { NextRequest, NextResponse } from "next/server";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { checkRateLimit, checkRateLimitByKey } from "@/lib/security/rate-limiter";
import { runCredentialPurge } from "@/lib/deposits/purge-credentials";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/credentials/purge
 * Manual admin trigger for H-2 credential retention purge.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  const ipRate = checkRateLimit(req, { maxRequests: 4, windowMs: 60_000 }, "admin_cred_purge_ip");
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak permintaan purge. Tunggu sebentar." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  if (auth.user?.id) {
    const adminRate = checkRateLimitByKey(`admin_cred_purge:${auth.user.id}`, {
      maxRequests: 4,
      windowMs: 60_000,
    });
    if (!adminRate.success) {
      return NextResponse.json(
        { success: false, error: "Batas frekuensi purge tercapai. Tunggu 1 menit." },
        { status: 429, headers: { "Retry-After": String(adminRate.retryAfterSeconds) } }
      );
    }
  }

  try {
    const result = await runCredentialPurge({
      actorId: auth.user?.id || null,
      actorEmail: auth.user?.email || null,
      ip: auth.clientIp,
      country: auth.country,
      source: "admin_manual",
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(
      "[ADMIN_PURGE_CREDENTIALS_ERR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal menjalankan pembersihan kredensial lama." },
      { status: 500 }
    );
  }
}
