import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { readServerEnv } from "@/lib/supabase/admin";
import { runCredentialPurge } from "@/lib/deposits/purge-credentials";

export const dynamic = "force-dynamic";

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

function isAuthorizedCronPurge(req: NextRequest): boolean {
  const cronSecret = readServerEnv("CRON_SECRET") || "";
  if (!cronSecret) return false;

  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const provided = authHeader.slice(7).trim();
    if (timingSafeEqualStr(provided, cronSecret)) {
      return true;
    }
  }

  const tsHeader = (req.headers.get("x-cron-timestamp") || "").trim();
  const sigHeader = (req.headers.get("x-cron-signature") || "").trim().toLowerCase();
  if (!tsHeader || !sigHeader) return false;

  const tsMs = Number(tsHeader);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60_000) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", cronSecret)
    .update(`purge-credentials:${tsHeader}`)
    .digest("hex")
    .toLowerCase();

  return timingSafeEqualStr(sigHeader, expectedHex);
}

/**
 * POST /api/cron/purge-credentials
 * Protected by CRON_SECRET (POST-only). Clears expired credentials from `deposit_credentials`
 * per CMS retention policy without deleting `deposits` or `deposit_checks`.
 */
export async function POST(req: NextRequest) {
  if (!isAuthorizedCronPurge(req)) {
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
