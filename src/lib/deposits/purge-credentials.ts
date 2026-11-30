import { supabaseAdmin } from "@/lib/supabase/admin";
import { DEFAULT_CONFIG } from "@/lib/site-config";
import { logAuditEvent } from "@/lib/security/audit-logger";

export interface CredentialPurgeResult {
  success: boolean;
  purgedRejectedCount: number;
  purgedAcceptedCount: number;
  totalPurged: number;
  retentionDaysRejected: number;
  retentionDaysAccepted: number;
  purgeAcceptedEnabled: boolean;
}

async function purgeCredentialsForStatus(params: {
  statuses: string[];
  cutoffIso: string;
  maxRows?: number;
}): Promise<number> {
  const maxRows = Math.min(2000, Math.max(1, params.maxRows ?? 1000));

  const { data: oldDeposits, error: depErr } = await supabaseAdmin
    .from("deposits")
    .select("id")
    .in("status", params.statuses)
    .lt("updated_at", params.cutoffIso)
    .order("updated_at", { ascending: true })
    .limit(maxRows);

  if (depErr || !oldDeposits || oldDeposits.length === 0) {
    return 0;
  }

  const depositIds = oldDeposits.map((d) => String(d.id)).filter(Boolean);
  let purgedTotal = 0;

  for (let i = 0; i < depositIds.length; i += 100) {
    const chunk = depositIds.slice(i, i + 100);
    // Only clear credentials where at least one credential field is still populated;
    // NEVER delete rows in `deposits` or `deposit_checks`.
    const { data: cleared, error: clearErr } = await supabaseAdmin
      .from("deposit_credentials")
      .update({
        password: null,
        totp_secret: null,
        updated_at: new Date().toISOString(),
      })
      .in("deposit_id", chunk)
      .or("password.not.is.null,totp_secret.not.is.null")
      .select("deposit_id");

    if (!clearErr && Array.isArray(cleared)) {
      purgedTotal += cleared.length;
    }
  }

  return purgedTotal;
}

/**
 * Purges expired `password` & `totp_secret` values from `public.deposit_credentials`
 * according to CMS retention policy (`site_config`):
 * - Always purges `rejected` deposits older than `credential_retention_days_rejected` (default 30d).
 * - Purges `accepted` deposits older than `credential_retention_days_accepted` (default 180d)
 *   ONLY when `credential_purge_accepted_enabled === true` (default false).
 * Never deletes rows in `deposits` or `deposit_checks`, and never logs credential values.
 */
export async function runCredentialPurge(context: {
  actorId?: string | null;
  actorEmail?: string | null;
  ip: string;
  country?: string | null;
  source: "cron" | "admin_manual";
}): Promise<CredentialPurgeResult> {
  let retentionDaysRejected = DEFAULT_CONFIG.credential_retention_days_rejected;
  let retentionDaysAccepted = DEFAULT_CONFIG.credential_retention_days_accepted;
  let purgeAcceptedEnabled = DEFAULT_CONFIG.credential_purge_accepted_enabled;

  const { data: cfgRow } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", "site_config")
    .maybeSingle();

  if (cfgRow?.value) {
    try {
      const parsed =
        typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
      const rejDays = Number(parsed?.credential_retention_days_rejected);
      const accDays = Number(parsed?.credential_retention_days_accepted);
      if (Number.isFinite(rejDays) && rejDays >= 1 && rejDays <= 3650) {
        retentionDaysRejected = Math.floor(rejDays);
      }
      if (Number.isFinite(accDays) && accDays >= 1 && accDays <= 3650) {
        retentionDaysAccepted = Math.floor(accDays);
      }
      if (typeof parsed?.credential_purge_accepted_enabled === "boolean") {
        purgeAcceptedEnabled = parsed.credential_purge_accepted_enabled;
      }
    } catch {
      // keep defaults
    }
  }

  const nowMs = Date.now();
  const rejectedCutoffIso = new Date(
    nowMs - retentionDaysRejected * 24 * 60 * 60 * 1000
  ).toISOString();

  const purgedRejectedCount = await purgeCredentialsForStatus({
    statuses: ["rejected"],
    cutoffIso: rejectedCutoffIso,
  });

  let purgedAcceptedCount = 0;
  if (purgeAcceptedEnabled) {
    const acceptedCutoffIso = new Date(
      nowMs - retentionDaysAccepted * 24 * 60 * 60 * 1000
    ).toISOString();
    purgedAcceptedCount = await purgeCredentialsForStatus({
      statuses: ["accepted"],
      cutoffIso: acceptedCutoffIso,
    });
  }

  const totalPurged = purgedRejectedCount + purgedAcceptedCount;

  await logAuditEvent({
    event: "ADMIN_CREDENTIAL_ACCESS",
    severity: "INFO",
    actorId: context.actorId || null,
    actorEmail: context.actorEmail || (context.source === "cron" ? "system:cron" : null),
    ip: context.ip,
    country: context.country || null,
    details: {
      action: "PURGE_OLD_CREDENTIALS",
      source: context.source,
      retentionDaysRejected,
      retentionDaysAccepted,
      purgeAcceptedEnabled,
      purgedRejectedCount,
      purgedAcceptedCount,
      totalPurged,
    },
  });

  return {
    success: true,
    purgedRejectedCount,
    purgedAcceptedCount,
    totalPurged,
    retentionDaysRejected,
    retentionDaysAccepted,
    purgeAcceptedEnabled,
  };
}
