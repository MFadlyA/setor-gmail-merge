import crypto from "crypto";
import { NextRequest } from "next/server";
import { readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";

const CRON_REPLAY_WINDOW_MS = 5 * 60_000;
const usedCronSignaturesMem = new Map<string, number>();

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

async function claimCronNonceOnce(sigHash: string): Promise<boolean> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + CRON_REPLAY_WINDOW_MS + 60_000).toISOString();

  // Layer 1: fast in-memory check per isolate
  if (usedCronSignaturesMem.size > 500) {
    for (const [k, exp] of usedCronSignaturesMem.entries()) {
      if (exp <= nowMs) usedCronSignaturesMem.delete(k);
    }
  }
  const existingMem = usedCronSignaturesMem.get(sigHash);
  if (existingMem && existingMem > nowMs) {
    return false;
  }

  // Layer 2: persistent DB atomic insert into `public.cron_nonces` (PK conflict = replay)
  try {
    await supabaseAdmin.from("cron_nonces").delete().lt("expires_at", nowIso);

    const { error } = await supabaseAdmin.from("cron_nonces").insert({
      sig_hash: sigHash,
      expires_at: expiresAtIso,
    });

    if (error) {
      if (error.code === "23505") {
        usedCronSignaturesMem.set(sigHash, nowMs + CRON_REPLAY_WINDOW_MS);
        return false;
      }
      // Graceful fallback if `cron_nonces` migration has not yet been applied
      if (!/does not exist|relation/i.test(error.message || "")) {
        console.warn("[CRON_NONCE_INSERT_WARN]", error.message);
      }
    }
  } catch {
    // Fall back to in-memory map if DB unavailable
  }

  usedCronSignaturesMem.set(sigHash, nowMs + CRON_REPLAY_WINDOW_MS);
  return true;
}

/**
 * Verifies a cron invocation using dedicated `CRON_SECRET`:
 * - Option A: `Authorization: Bearer <CRON_SECRET>`
 * - Option B: Worker `scheduled()` HMAC-SHA256 (`x-cron-timestamp` + `x-cron-signature`),
 *   protected against cross-isolate replay via `public.cron_nonces`.
 */
export async function verifyCronRequest(
  req: NextRequest,
  scope: string
): Promise<boolean> {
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
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > CRON_REPLAY_WINDOW_MS) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", cronSecret)
    .update(`${scope}:${tsHeader}`)
    .digest("hex")
    .toLowerCase();

  if (!timingSafeEqualStr(sigHeader, expectedHex)) {
    return false;
  }

  const sigHash = crypto
    .createHash("sha256")
    .update(`${scope}:${tsHeader}:${sigHeader}`)
    .digest("hex");

  return claimCronNonceOnce(sigHash);
}
