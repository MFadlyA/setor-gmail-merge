import { supabaseAdmin } from "@/lib/supabase/admin";

const LINK_CODE_TTL_MS = 10 * 60_000;

export interface LinkedTelegramProfile {
  id: string;
  name: string;
  notify_telegram: boolean;
}

const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars (40-bit entropy at length 8)
const LINK_CODE_LENGTH = 8;

function generateLinkCode(): string {
  const bytes = new Uint8Array(LINK_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < LINK_CODE_LENGTH; i++) {
    out += LINK_CODE_ALPHABET[bytes[i] & 31];
  }
  return out;
}

export async function issueLinkCode(
  chatId: string
): Promise<{ code: string; expiresAt: string } | null> {
  const nowIso = new Date().toISOString();

  try {
    // Cleanup expired codes lazily
    await supabaseAdmin.from("telegram_link_codes").delete().lt("expires_at", nowIso);

    // Reuse active code for same chatId (anti-spam /start)
    const { data: existing, error: selErr } = await supabaseAdmin
      .from("telegram_link_codes")
      .select("code, expires_at")
      .eq("chat_id", chatId)
      .gt("expires_at", nowIso)
      .limit(1);

    if (selErr) {
      console.warn("[TG_LINK_CODE_SELECT_ERR]", selErr.message);
      return null;
    }

    if (existing && existing.length > 0) {
      return {
        code: String(existing[0].code),
        expiresAt: String(existing[0].expires_at),
      };
    }

    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString();

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateLinkCode();
      const { error: insErr } = await supabaseAdmin
        .from("telegram_link_codes")
        .insert({ code, chat_id: chatId, expires_at: expiresAt });

      if (!insErr) {
        return { code, expiresAt };
      }

      if (insErr.code === "23505") {
        continue;
      }

      console.warn("[TG_LINK_CODE_INSERT_ERR]", insErr.message);
      return null;
    }

    return null;
  } catch (err) {
    console.warn("[TG_LINK_CODE_ERR]", err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function consumeLinkCode(code: string): Promise<string | null> {
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{6,10}$/.test(cleanCode)) return null;
  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await supabaseAdmin
      .from("telegram_link_codes")
      .delete()
      .eq("code", cleanCode)
      .gt("expires_at", nowIso)
      .select("chat_id");

    if (error || !data || data.length === 0) {
      return null;
    }

    return String(data[0].chat_id);
  } catch {
    return null;
  }
}

export async function findProfileByChatId(
  chatId: string
): Promise<LinkedTelegramProfile | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("id, name, notify_telegram")
      .eq("telegram_chat_id", chatId)
      .maybeSingle();

    if (error) {
      console.warn("[TG_FIND_PROFILE_WARN]", error.message);
      return null;
    }

    if (!data) return null;

    return {
      id: String(data.id),
      name: String(data.name || "Pengguna"),
      notify_telegram: data.notify_telegram !== false,
    };
  } catch {
    return null;
  }
}

export async function unlinkChat(chatId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .update({
        telegram_chat_id: null,
        telegram_linked_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("telegram_chat_id", chatId)
      .select("id");

    if (error) {
      console.warn("[TG_UNLINK_WARN]", error.message);
      return false;
    }

    return Boolean(data && data.length > 0);
  } catch {
    return false;
  }
}
