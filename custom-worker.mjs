import handler from "./.open-next/worker.js";

export {
  DOQueueHandler,
  DOShardedTagCache,
  BucketCachePurge,
} from "./.open-next/worker.js";

/**
 * Computes HMAC-SHA256 hex digest using Web Crypto API inside Cloudflare Workers.
 */
async function signCronPayload(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Lightweight zero-dependency Sentry HTTP event forwarder for uncaught Worker errors (P-2).
 */
async function captureWorkerSentryException(env, err, tags) {
  const rawDsn = env?.SENTRY_DSN;
  if (!rawDsn || typeof rawDsn !== "string") return;
  try {
    const parsed = new URL(rawDsn.trim());
    const publicKey = parsed.username;
    const segments = parsed.pathname.split("/").filter(Boolean);
    const projectId = segments.pop();
    if (!publicKey || !projectId) return;
    const basePath = segments.length > 0 ? `/${segments.join("/")}` : "";
    const endpoint = `${parsed.protocol}//${parsed.host}${basePath}/api/${projectId}/store/`;

    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const eventId = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const errObj = err instanceof Error ? err : new Error(String(err || "Worker uncaught error"));
    await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=setorgmail-worker/1.0`,
      },
      body: JSON.stringify({
        event_id: eventId,
        timestamp: Math.floor(Date.now() / 1000),
        platform: "javascript",
        level: "error",
        environment: env?.DANA_ENV === "production" ? "production" : "sandbox",
        exception: {
          values: [
            {
              type: errObj.name || "Error",
              value: (errObj.message || "Worker error").slice(0, 1000),
            },
          ],
        },
        tags,
      }),
    });
  } catch {
    // Non-blocking error telemetry
  }
}

const ALERT_5XX_COOLDOWN_MS = 60_000;
const last5xxAlertByPath = new Map();

async function notifyWorker5xxTelegram(env, pathname, label, detail) {
  const token = env?.TELEGRAM_BOT_TOKEN;
  const chatId = env?.TELEGRAM_ADMIN_CHAT_ID || env?.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  const now = Date.now();
  const prevTs = last5xxAlertByPath.get(pathname) || 0;
  if (now - prevTs < ALERT_5XX_COOLDOWN_MS) {
    return;
  }
  if (last5xxAlertByPath.size > 200) {
    last5xxAlertByPath.clear();
  }
  last5xxAlertByPath.set(pathname, now);

  try {
    const safeDetail = String(detail || "Unknown 5xx error").slice(0, 600);
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `🚨 CRITICAL 5XX WORKER ALERT\nRoute: ${label}\nDetail: ${safeDetail}`,
      }),
    });
  } catch (err) {
    console.error("[WORKER_5XX_TELEGRAM_ERR]", err);
  }
}

const workerEntrypoint = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      const response = await handler.fetch(request, env, ctx);
      if (response.status >= 500 && url.pathname.startsWith("/api/")) {
        const alertPromise = notifyWorker5xxTelegram(
          env,
          url.pathname,
          `${request.method} ${url.pathname} (HTTP ${response.status})`,
          `API returned status ${response.status}`
        );
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(alertPromise);
        } else {
          await alertPromise;
        }
      }
      return response;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const reportPromise = Promise.all([
        notifyWorker5xxTelegram(
          env,
          url.pathname,
          `${request.method} ${url.pathname} (Uncaught)`,
          msg
        ),
        captureWorkerSentryException(env, err, {
          pathname: url.pathname,
          method: request.method,
        }),
      ]);
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(reportPromise);
      } else {
        await reportPromise;
      }
      throw err;
    }
  },

  /**
   * Cloudflare Cron Trigger (every 5 minutes)
   * Automatically reconciles any uncertain/pending DANA disbursements (`status = 'diproses'`
   * with `dana_partner_reference_no IS NOT NULL`) without waiting for Admin manual action.
   */
  async scheduled(controller, env, ctx) {
    const signingKey = env?.CRON_SECRET || "";

    if (!signingKey) {
      console.warn("[DANA_CRON] Skipping scheduled reconcile: CRON_SECRET is not configured in env.");
      return;
    }

    const runTask = async () => {
      try {
        const ts = String(Date.now());
        const sig = await signCronPayload(signingKey, `dana-reconcile:${ts}`);
        const origin = (env?.DANA_ORIGIN || env?.ORIGIN || "https://www.setorgmail.com").replace(/\/+$/, "");

        const req = new Request(`${origin}/api/cron/dana-reconcile`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-cron-timestamp": ts,
            "x-cron-signature": sig,
            "x-cron-schedule": controller?.cron || "*/5 * * * *",
          },
          body: "{}",
        });

        const res = await handler.fetch(req, env, ctx);
        if (!res.ok) {
          console.warn("[DANA_CRON] Reconcile returned non-200:", res.status);
        }
      } catch (err) {
        console.error("[DANA_CRON] Scheduled reconcile error:", err);
      }
    };

    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(runTask());
    } else {
      await runTask();
    }
  },
};

export default workerEntrypoint;
