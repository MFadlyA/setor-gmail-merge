import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { reportServerError5xx } from "@/lib/security/error-reporter";
import { runDanaReconciliation } from "@/lib/dana/reconcile";
import { runTelegramCronTasksSafe } from "@/lib/telegram-bot/admin";

export const dynamic = "force-dynamic";

// Retensi 90 hari sesuai spek Log Aktivitas User (ubah di satu tempat ini saja)
const USER_ACTIVITY_RETENTION_DAYS = 90;
const CRON_REPLAY_WINDOW_MS = 5 * 60_000;
const usedCronSignatures = new Map<string, number>();

function resolveCronSigningKey(): string {
  // Strictly require dedicated CRON_SECRET — never reuse DANA or Supabase service role keys
  return readServerEnv("CRON_SECRET") || "";
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

async function claimCronSignatureOnce(sigKey: string): Promise<boolean> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + CRON_REPLAY_WINDOW_MS + 60_000).toISOString();

  if (usedCronSignatures.size > 500) {
    for (const [k, exp] of usedCronSignatures.entries()) {
      if (exp <= nowMs) usedCronSignatures.delete(k);
    }
  }
  const existing = usedCronSignatures.get(sigKey);
  if (existing && existing > nowMs) return false;

  const dbKey = `cron_sig:${sigKey.slice(0, 48)}`;
  try {
    await supabaseAdmin
      .from("telegram_bot_sessions")
      .delete()
      .like("chat_id", "cron_sig:%")
      .lt("expires_at", nowIso);

    const { error } = await supabaseAdmin.from("telegram_bot_sessions").insert({
      chat_id: dbKey,
      state: { mode: "cron_replay" },
      expires_at: expiresAtIso,
      updated_at: nowIso,
    });

    if (error && error.code === "23505") {
      usedCronSignatures.set(sigKey, nowMs + CRON_REPLAY_WINDOW_MS);
      return false;
    }
  } catch {
    // Fallback to in-memory replay map
  }

  usedCronSignatures.set(sigKey, nowMs + CRON_REPLAY_WINDOW_MS);
  return true;
}

async function isAuthorizedCronRequest(req: NextRequest): Promise<boolean> {
  const explicitCronSecret = resolveCronSigningKey();
  if (!explicitCronSecret) {
    return false;
  }

  // Option A: Explicit CRON_SECRET Bearer token
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const provided = authHeader.slice(7).trim();
    if (
      provided.length === explicitCronSecret.length &&
      timingSafeHexEqual(provided, explicitCronSecret)
    ) {
      return true;
    }
  }

  // Option B: Internal Cloudflare Worker `scheduled()` HMAC-SHA256 signature (one-time per timestamp+sig)
  const tsHeader = (req.headers.get("x-cron-timestamp") || "").trim();
  const sigHeader = (req.headers.get("x-cron-signature") || "").trim().toLowerCase();

  if (!tsHeader || !sigHeader) {
    return false;
  }

  const tsMs = Number(tsHeader);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > CRON_REPLAY_WINDOW_MS) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", explicitCronSecret)
    .update(`dana-reconcile:${tsHeader}`)
    .digest("hex")
    .toLowerCase();

  if (!timingSafeHexEqual(sigHeader, expectedHex)) {
    return false;
  }

  return claimCronSignatureOnce(`${tsHeader}:${sigHeader}`);
}

async function handleCron(req: NextRequest) {
  if (!(await isAuthorizedCronRequest(req))) {
    return NextResponse.json(
      { success: false, error: "Unauthorized cron invocation" },
      { status: 401 }
    );
  }

  let response: NextResponse;

  try {
    const summary = await runDanaReconciliation({ limit: 25 });

    if (summary.checkedCount > 0) {
      await logAuditEvent({
        event: "WITHDRAWAL_STATUS_CHANGE",
        severity: "INFO",
        actorEmail: "system:cloudflare-cron",
        ip: "cloudflare-cron",
        details: {
          action: "AUTO_CRON_DANA_RECONCILE",
          schedule: req.headers.get("x-cron-schedule") || "*/5 * * * *",
          checkedCount: summary.checkedCount,
          settledSuccessCount: summary.settledSuccessCount,
          refundedCount: summary.refundedCount,
          stillPendingCount: summary.stillPendingCount,
        },
      });
    }

    // Prune `dana_webhook_logs` older than 90 days after reconcile succeeds (B7)
    let prunedWebhookLogsCount: number | null = null;
    if (summary.success) {
      try {
        const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const { count, error: pruneErr } = await supabaseAdmin
          .from("dana_webhook_logs")
          .delete({ count: "exact" })
          .lt("received_at", cutoffIso);

        if (pruneErr) {
          if (!/does not exist|relation/i.test(pruneErr.message || "")) {
            console.warn("[DANA_CRON_PRUNE_WEBHOOK_LOGS_ERROR]", pruneErr.message);
          }
        } else {
          prunedWebhookLogsCount = count ?? 0;
          console.log(
            `[DANA_CRON] Pruned ${prunedWebhookLogsCount} dana_webhook_logs rows older than 90 days.`
          );
        }
      } catch (pruneEx) {
        console.warn(
          "[DANA_CRON_PRUNE_WEBHOOK_LOGS_EXCEPTION]",
          pruneEx instanceof Error ? pruneEx.message : String(pruneEx)
        );
      }
    }

    // Prune `user_activity_logs` older than USER_ACTIVITY_RETENTION_DAYS (non-blocking)
    let prunedActivityLogsCount: number | null = null;
    try {
      const activityCutoffIso = new Date(
        Date.now() - USER_ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      const { count, error: actPruneErr } = await supabaseAdmin
        .from("user_activity_logs")
        .delete({ count: "exact" })
        .lt("created_at", activityCutoffIso);

      if (actPruneErr) {
        if (!/does not exist|relation/i.test(actPruneErr.message || "")) {
          console.warn("[CRON_PRUNE_USER_ACTIVITY_LOGS_ERROR]", actPruneErr.message);
        }
      } else {
        prunedActivityLogsCount = count ?? 0;
        console.log(
          `[CRON] Pruned ${prunedActivityLogsCount} user_activity_logs rows older than ${USER_ACTIVITY_RETENTION_DAYS} days.`
        );
      }
    } catch (actPruneEx) {
      console.warn(
        "[CRON_PRUNE_USER_ACTIVITY_LOGS_EXCEPTION]",
        actPruneEx instanceof Error ? actPruneEx.message : String(actPruneEx)
      );
    }

    response = NextResponse.json(
      {
        ...summary,
        prunedWebhookLogsCount,
        prunedActivityLogsCount,
      },
      { status: 200 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Cron reconciliation failed";
    console.error("[DANA_CRON_RECONCILE_ERROR]", msg);
    await reportServerError5xx({
      route: "/api/cron/dana-reconcile",
      error: err,
      ip: "cron",
    });
    response = NextResponse.json({ success: false, error: msg }, { status: 500 });
  }

  await runTelegramCronTasksSafe();
  return response;
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}
