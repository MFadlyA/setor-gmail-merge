/**
 * Zero-dependency lightweight Sentry HTTP Event reporter (P-2).
 * Replaces the ~2.6 MB `@sentry/nextjs` + `@opentelemetry` SDK bundle while keeping
 * full Sentry error ingestion compatibility via the standard `/api/<project_id>/store/` API.
 */

export interface SentryCaptureOptions {
  dsn?: string | null;
  environment?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
}

interface ParsedDsn {
  endpoint: string;
  publicKey: string;
}

function parseSentryDsn(rawDsn: string): ParsedDsn | null {
  try {
    const url = new URL(rawDsn.trim());
    const publicKey = url.username;
    const segments = url.pathname.split("/").filter(Boolean);
    const projectId = segments.pop();
    if (!publicKey || !projectId || (url.protocol !== "https:" && url.protocol !== "http:")) {
      return null;
    }
    const basePath = segments.length > 0 ? `/${segments.join("/")}` : "";
    return {
      endpoint: `${url.protocol}//${url.host}${basePath}/api/${projectId}/store/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

function generateEventId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function captureSentryException(
  error: unknown,
  options: SentryCaptureOptions
): Promise<boolean> {
  const rawDsn = options.dsn?.trim();
  if (!rawDsn) return false;

  const parsed = parseSentryDsn(rawDsn);
  if (!parsed) return false;

  const errObj =
    error instanceof Error
      ? error
      : new Error(typeof error === "string" ? error : "Unexpected error");

  const payload = {
    event_id: generateEventId(),
    timestamp: Math.floor(Date.now() / 1000),
    platform: "javascript",
    level: "error",
    environment: options.environment || "production",
    logger: "setorgmail-lite",
    exception: {
      values: [
        {
          type: errObj.name || "Error",
          value: (errObj.message || "Unknown error").slice(0, 1000),
          stacktrace: errObj.stack
            ? {
                frames: errObj.stack
                  .split("\n")
                  .slice(1, 25)
                  .reverse()
                  .map((line) => ({ function: line.trim().slice(0, 240) })),
              }
            : undefined,
        },
      ],
    },
    tags: options.tags || undefined,
    extra: options.extra || undefined,
  };

  try {
    const res = await fetch(parsed.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=setorgmail-lite/1.0`,
      },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
        ? AbortSignal.timeout(3000)
        : undefined,
    });
    return res.ok;
  } catch {
    return false;
  }
}
