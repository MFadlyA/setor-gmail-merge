import { notifySecurityAlert } from "@/lib/telegram";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { readServerEnv } from "@/lib/supabase/admin";
import { captureSentryException } from "@/lib/security/sentry-lite";

export interface ReportServerErrorInput {
  route: string;
  error: unknown;
  ip?: string;
  actorId?: string | null;
  actorEmail?: string | null;
  extra?: Record<string, unknown>;
}

/**
 * Reports unexpected 5xx server errors:
 * 1. Sends to Sentry via lightweight HTTP store API when `SENTRY_DSN` is configured.
 * 2. Always records `SERVER_ERROR_5XX` in `audit_logs` + triggers Telegram CRITICAL alert
 *    as an immediate operational alert / fallback when `SENTRY_DSN` is unset.
 */
export async function reportServerError5xx(input: ReportServerErrorInput): Promise<void> {
  const errObj =
    input.error instanceof Error
      ? input.error
      : new Error(typeof input.error === "string" ? input.error : "Unexpected server error");
  const dsn = readServerEnv("SENTRY_DSN");

  if (dsn) {
    try {
      await captureSentryException(errObj, {
        dsn,
        environment: readServerEnv("DANA_ENV") === "production" ? "production" : "sandbox",
        tags: { route: input.route },
        extra: {
          actorId: input.actorId || undefined,
          ip: input.ip || undefined,
          ...(input.extra || {}),
        },
      });
    } catch (sentryErr) {
      console.warn(
        "[SENTRY_CAPTURE_FAILED]",
        sentryErr instanceof Error ? sentryErr.message : String(sentryErr)
      );
    }
  }

  try {
    await logAuditEvent({
      event: "SERVER_ERROR_5XX",
      severity: "CRITICAL",
      actorId: input.actorId || null,
      actorEmail: input.actorEmail || null,
      ip: input.ip || "server",
      details: {
        route: input.route,
        message: errObj.message.slice(0, 400),
        sentryEnabled: Boolean(dsn),
        ...(input.extra || {}),
      },
    });
  } catch (fallbackErr) {
    console.error("[ERROR_REPORTER_FALLBACK]", fallbackErr);
    await notifySecurityAlert({
      title: "SERVER_ERROR_5XX",
      severity: "CRITICAL",
      action: input.route,
      ip: input.ip || "server",
      userId: input.actorId,
      email: input.actorEmail,
      details: errObj.message.slice(0, 400),
    }).catch(() => {});
  }
}
