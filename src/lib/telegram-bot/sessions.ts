import { supabaseAdmin } from "@/lib/supabase/admin";

export type BotChatSessionState =
  | {
      mode: "setor_email";
      categoryId: "good" | "bebas";
    }
  | {
      mode: "wd_phone";
      savedPhone?: string;
    }
  | {
      mode: "wd_amount";
      phone: string;
    }
  | {
      mode: "wd_confirm";
      phone: string;
      amount: number;
      taxFee: number;
      netAmount: number;
      customerName: string;
      nonce: string;
    };

const memorySessionFallback = new Map<
  string,
  { state: BotChatSessionState; expiresAtMs: number }
>();

function pruneMemoryFallback(nowMs: number) {
  if (memorySessionFallback.size < 500) return;
  for (const [k, v] of memorySessionFallback.entries()) {
    if (v.expiresAtMs <= nowMs) {
      memorySessionFallback.delete(k);
    }
  }
}

export async function getChatSession(chatId: string): Promise<BotChatSessionState | null> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  try {
    const { data, error } = await supabaseAdmin
      .from("telegram_bot_sessions")
      .select("state, expires_at")
      .eq("chat_id", chatId)
      .gt("expires_at", nowIso)
      .maybeSingle();

    if (!error) {
      if (!data?.state || typeof data.state !== "object") {
        memorySessionFallback.delete(chatId);
        return null;
      }
      return data.state as BotChatSessionState;
    }
  } catch {
    // Fallback to memory below if table not migrated yet
  }

  const mem = memorySessionFallback.get(chatId);
  if (!mem || mem.expiresAtMs <= nowMs) {
    memorySessionFallback.delete(chatId);
    return null;
  }
  return mem.state;
}

export async function setChatSession(
  chatId: string,
  state: BotChatSessionState,
  ttlMs = 10 * 60_000
): Promise<void> {
  const nowMs = Date.now();
  const expiresAtMs = nowMs + ttlMs;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  pruneMemoryFallback(nowMs);
  memorySessionFallback.set(chatId, { state, expiresAtMs });

  try {
    await supabaseAdmin.from("telegram_bot_sessions").delete().lt("expires_at", nowIso);
    await supabaseAdmin.from("telegram_bot_sessions").upsert(
      {
        chat_id: chatId,
        state,
        expires_at: expiresAtIso,
        updated_at: nowIso,
      },
      { onConflict: "chat_id" }
    );
  } catch {
    // In-memory fallback already populated
  }
}

export async function clearChatSession(chatId: string): Promise<void> {
  memorySessionFallback.delete(chatId);
  try {
    await supabaseAdmin.from("telegram_bot_sessions").delete().eq("chat_id", chatId);
  } catch {
    // Ignore if table not migrated
  }
}

export type WdConfirmSessionState = Extract<BotChatSessionState, { mode: "wd_confirm" }>;

/**
 * Atomically consumes a `wd_confirm` session matching `expectedNonce` in a single
 * `DELETE ... WHERE chat_id = $1 AND state->>'nonce' = $2 AND expires_at > now() RETURNING state`
 * statement so rapid double-taps or webhook retries cannot execute a withdrawal twice.
 */
export async function consumeChatSession(
  chatId: string,
  expectedNonce: string
): Promise<WdConfirmSessionState | null> {
  if (!chatId || !expectedNonce) return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  try {
    const { data, error } = await supabaseAdmin
      .from("telegram_bot_sessions")
      .delete()
      .eq("chat_id", chatId)
      .eq("state->>mode", "wd_confirm")
      .eq("state->>nonce", expectedNonce)
      .gt("expires_at", nowIso)
      .select("state");

    if (!error) {
      memorySessionFallback.delete(chatId);
      if (!data || data.length === 0) return null;
      const state = data[0]?.state as BotChatSessionState | undefined;
      if (!state || state.mode !== "wd_confirm" || state.nonce !== expectedNonce) {
        return null;
      }
      return state;
    }
  } catch {
    // Fall through to memory fallback only if DB table is unavailable
  }

  const mem = memorySessionFallback.get(chatId);
  if (
    !mem ||
    mem.expiresAtMs <= nowMs ||
    mem.state.mode !== "wd_confirm" ||
    mem.state.nonce !== expectedNonce
  ) {
    return null;
  }
  memorySessionFallback.delete(chatId);
  return mem.state;
}
