import { NextRequest, NextResponse } from "next/server";
import { verifyCronRequest } from "@/lib/security/cron-auth";
import { runCredentialPurge } from "@/lib/deposits/purge-credentials";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/purge-credentials
 * Protected by CRON_SECRET (POST-only + DB anti-replay). Clears expired credentials from
 * `deposit_credentials` per CMS retention policy without deleting `deposits` or `deposit_checks`.
 */
export async function POST(req: NextRequest) {
  if (!(await verifyCronRequest(req, "purge-credentials"))) {
    return NextResponse.json(
      { success: false, error: "Unauthorized cron invocation" },
      { status: 401 }
    );
  }

  try {
    const result = await runCredentialPurge({
      actorEmail: "system:cron-purge-credentials",
      ip: "cloudflare-cron",
      source: "cron",
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(
      "[CRON_PURGE_CREDENTIALS_ERR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal membersihkan kredensial lama." },
      { status: 500 }
    );
  }
}
