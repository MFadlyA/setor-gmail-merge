import { notifySecurityAlert } from "@/lib/telegram";
import { getSupabaseAdminConfig, supabaseAdmin } from "@/lib/supabase/admin";

export interface AuditLogEntry {
  event:
    | "AUTH_SUCCESS"
    | "AUTH_FAILED"
    | "UNAUTHORIZED_ACCESS_ATTEMPT"
    | "RATE_LIMIT_EXCEEDED"
    | "CSRF_BLOCKED"
    | "UPDATE_BALANCE"
    | "TOGGLE_BLOCK_USER"
    | "DELETE_USER"
    | "DEPOSIT_STATUS_CHANGE"
    | "WITHDRAWAL_STATUS_CHANGE"
    | "DANA_WEBHOOK_NOTIFY"
    | "CMS_CONFIG_UPDATE"
    | "ADMIN_CREDENTIAL_ACCESS"
    | "SERVER_ERROR_5XX"
    | "TELEGRAM_LINK_CHANGE"
    | "SCAN_PROBE_BLOCKED"
    | "ANOMALY_DETECTED";
  severity?: "CRITICAL" | "WARNING" | "INFO";
  actorId?: string | null;
  actorEmail?: string | null;
  targetId?: string | null;
  ip: string;
  country?: string | null;
  userAgent?: string | null;
  details?: Record<string, any> | string;
}

function normalizeAuditDetails(
  severity: "CRITICAL" | "WARNING" | "INFO",
  details: AuditLogEntry["details"],
  userAgent?: string | null
): Record<string, unknown> {
  if (details && typeof details === "object" && !Array.isArray(details)) {
    return {
      severity,
      ...(userAgent ? { userAgent } : {}),
      ...details,
    };
  }
  if (typeof details === "string" && details.trim()) {
    return {
      severity,
      ...(userAgent ? { userAgent } : {}),
      message: details,
    };
  }
  return {
    severity,
    ...(userAgent ? { userAgent } : {}),
  };
}

/**
 * Centrally logs security and administrative events:
 * 1. Structured Console Logging (Cloudflare Workers observability stream)
 * 2. Persistent INSERT to `public.audit_logs` via service role (non-blocking try/catch)
 * 3. Telegram alert dispatch for WARNING or CRITICAL events
 */
export async function logAuditEvent(entry: AuditLogEntry): Promise<void> {
  const severity = entry.severity || "INFO";
  const detailsStr =
    typeof entry.details === "object"
      ? JSON.stringify(entry.details)
      : entry.details || "";

  // 1. Structured Console Logging (always executes)
  console.log(
    JSON.stringify({
      security_event: entry.event,
      severity,
      actor: entry.actorEmail || entry.actorId || "anonymous",
      target: entry.targetId,
      ip: entry.ip,
      country: entry.country,
      timestamp: new Date().toISOString(),
      details: entry.details,
    })
  );

  // 2. Persist to PostgreSQL `public.audit_logs` via service-role (must never break caller if table missing/unavailable)
  try {
    const { hasServiceRoleKey } = getSupabaseAdminConfig();
    if (hasServiceRoleKey) {
      const { error: insertErr } = await supabaseAdmin.from("audit_logs").insert({
        actor_id: entry.actorId || null,
        actor_email: entry.actorEmail || null,
        event: entry.event,
        target_id: entry.targetId || null,
        ip: entry.ip || null,
        country: entry.country || null,
        details: normalizeAuditDetails(severity, entry.details, entry.userAgent),
      });
      if (insertErr) {
        console.warn("[AUDIT_LOGS_INSERT_SKIPPED]", insertErr.message);
      }
    }
  } catch (err) {
    console.warn(
      "[AUDIT_LOGS_INSERT_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
  }

  // 3. Alert via Telegram on WARNING or CRITICAL events
  if (severity === "CRITICAL" || severity === "WARNING") {
    notifySecurityAlert({
      title: entry.event,
      severity,
      action: entry.event,
      ip: entry.ip,
      country: entry.country,
      userAgent: entry.userAgent,
      userId: entry.actorId,
      email: entry.actorEmail,
      details: detailsStr,
    }).catch((err) => {
      console.error("Failed to dispatch security alert to Telegram:", err);
    });
  }
}
