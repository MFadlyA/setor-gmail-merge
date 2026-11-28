import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readServerEnv } from "@/lib/supabase/admin";

const TELEGRAM_API_BASE = "https://api.telegram.org";
const MAX_TELEGRAM_TEXT_LENGTH = 4000;

export async function tgApi(
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const token = readServerEnv("TELEGRAM_BOT_TOKEN");
  if (!token) {
    console.warn("[TG_BOT] TELEGRAM_BOT_TOKEN belum dikonfigurasi.");
    return { ok: false, description: "TELEGRAM_BOT_TOKEN missing" };
  }

  try {
    const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });

    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: unknown; description?: string }
      | null;

    if (!res.ok || !data?.ok) {
      console.warn(
        `[TG_BOT_API_FAIL] method=${method} status=${res.status} desc=${data?.description || "unknown"}`
      );
      return { ok: false, description: data?.description || `HTTP ${res.status}` };
    }

    return { ok: true, result: data.result };
  } catch (err) {
    console.warn(
      `[TG_BOT_API_ERR] method=${method}`,
      err instanceof Error ? err.message : "Request failed"
    );
    return { ok: false, description: err instanceof Error ? err.message : "Request failed" };
  }
}

export async function sendBotMessage(chatId: string, html: string): Promise<boolean> {
  if (!chatId || !html) return false;
  const text = html.length > MAX_TELEGRAM_TEXT_LENGTH ? `${html.slice(0, MAX_TELEGRAM_TEXT_LENGTH - 3)}...` : html;
  const res = await tgApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  });
  return res.ok;
}

export function runInBackground(task: () => Promise<unknown>): void {
  const promise = task().catch((err) => {
    console.error("[TG_BOT_BG]", err instanceof Error ? err.message : String(err));
  });

  try {
    const cf = getCloudflareContext({ async: false }) as unknown as
      | { ctx?: { waitUntil?: (p: Promise<unknown>) => void } }
      | undefined;
    if (cf?.ctx && typeof cf.ctx.waitUntil === "function") {
      cf.ctx.waitUntil(promise);
      return;
    }
  } catch {
    // Fallback for Next dev/Node runtime without Cloudflare context
  }

  void promise;
}

export function getAdminChatId(): string | null {
  const dedicated = readServerEnv("TELEGRAM_ADMIN_CHAT_ID");
  if (dedicated && /^\d+$/.test(dedicated)) {
    return dedicated;
  }

  const shared = readServerEnv("TELEGRAM_CHAT_ID");
  if (shared && /^\d+$/.test(shared)) {
    return shared;
  }

  return null;
}

export function isAdminChat(chatId: string, chatType?: string): boolean {
  if (chatType !== "private") return false;
  const adminId = getAdminChatId();
  return Boolean(adminId && chatId === adminId);
}

export async function sendAdminMessage(html: string): Promise<boolean> {
  const adminId = getAdminChatId();
  if (!adminId) {
    console.warn("[TG_BOT] Admin private chat ID belum dikonfigurasi.");
    return false;
  }
  return sendBotMessage(adminId, html);
}
