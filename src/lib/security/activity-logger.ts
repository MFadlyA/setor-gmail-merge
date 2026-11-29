import { getSupabaseAdminConfig, supabaseAdmin } from "@/lib/supabase/admin";

export const USER_ACTIVITY_EVENTS = [
  "LOGIN_SUCCESS",
  "LOGOUT",
  "TELEGRAM_LINKED",
  "TELEGRAM_UNLINKED",
  "DEPOSIT_CREATED",
  "DEPOSIT_DECIDED",
  "WITHDRAWAL_REQUESTED",
  "WITHDRAWAL_DECIDED",
  "MINIAPP_DEPOSIT_CREATED",
] as const;

export type UserActivityEvent = (typeof USER_ACTIVITY_EVENTS)[number];

export interface UserActivityEntry {
  event: UserActivityEvent;
  actorId?: string | null;
  actorEmail?: string | null;
  targetId?: string | null;
  targetType?: string | null;
  ip?: string | null;
  country?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | null;
}

const SENSITIVE_KEY_RE =
  /password|token|secret|totp|otp|cookie|authorization|session|refresh/i;

export function maskDanaDestination(accountNumber: unknown): string | null {
  if (typeof accountNumber !== "string" && typeof accountNumber !== "number") {
    return null;
  }
  const digits = String(accountNumber).replace(/\D/g, "");
  if (!digits) return null;
  const tail = digits.slice(-4);
  return `****${tail}`;
}

function sanitizeValue(val: unknown, depth = 0): unknown {
  if (depth > 3 || val === null || val === undefined) return val ?? null;
  if (Array.isArray(val)) {
    return val.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      out[k] = sanitizeValue(v, depth + 1);
    }
    return out;
  }
  if (typeof val === "string") {
    return val.slice(0, 300);
  }
  return val;
}

function sanitizeActivityDetails(
  details: UserActivityEntry["details"]
): Record<string, unknown> | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return null;
  }
  return sanitizeValue(details, 0) as Record<string, unknown>;
}

/**
 * Logs end-to-end user business activity (non-blocking, no Telegram alerts):
 * 1. Structured JSON console log
 * 2. Persistent INSERT to `public.user_activity_logs` via service_role
 */
export async function logUserActivity(entry: UserActivityEntry): Promise<void> {
  const safeDetails = sanitizeActivityDetails(entry.details);

  // 1. Structured Console Logging
  console.log(
    JSON.stringify({
      activity_event: entry.event,
      actor: entry.actorEmail || entry.actorId || "anonymous",
      target_id: entry.targetId || null,
      target_type: entry.targetType || null,
      ip: entry.ip || null,
      country: entry.country || null,
      timestamp: new Date().toISOString(),
      details: safeDetails,
    })
  );

  // 2. Non-blocking persist to `public.user_activity_logs`
  try {
    const { hasServiceRoleKey } = getSupabaseAdminConfig();
    if (hasServiceRoleKey) {
      const { error: insertErr } = await supabaseAdmin
        .from("user_activity_logs")
        .insert({
          actor_id: entry.actorId || null,
          actor_email: entry.actorEmail || null,
          event: entry.event,
          target_id: entry.targetId || null,
          target_type: entry.targetType || null,
          ip: entry.ip || null,
          country: entry.country || null,
          user_agent: entry.userAgent ? entry.userAgent.slice(0, 300) : null,
          details: safeDetails,
        });
      if (insertErr) {
        console.warn("[USER_ACTIVITY_LOGS_INSERT_SKIPPED]", insertErr.message);
      }
    }
  } catch (err) {
    console.warn(
      "[USER_ACTIVITY_LOGS_INSERT_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
  }
}
