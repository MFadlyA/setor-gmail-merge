import { supabaseAdmin } from "@/lib/supabase/admin";

const BOT_STATE_TABLE = "telegram_bot_state";
const BOT_STATE_ROW_KEY = "default";
const LEGACY_APP_SETTINGS_KEY = "telegram_bot_state";

export interface BotState {
  last_activity_flush_at?: string;
  last_mda_check_at?: string;
  last_mda_low_alert_at?: string;
  last_queue_alert_at?: string;
  last_daily_summary_date?: string;
  last_anomaly_scan_at?: string;
  anomaly_sent_map?: Record<string, string>;
}

function parseBotStateValue(value: unknown): BotState {
  if (!value) return {};
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as BotState;
  } catch {
    return {};
  }
}

export async function loadBotState(): Promise<BotState> {
  try {
    // Primary: dedicated service-role-only `telegram_bot_state` table
    const { data, error } = await supabaseAdmin
      .from(BOT_STATE_TABLE)
      .select("value")
      .eq("key", BOT_STATE_ROW_KEY)
      .maybeSingle();

    if (!error) {
      return parseBotStateValue(data?.value);
    }

    // Fallback when `20261201_batch3_rls_and_privileges.sql` has not yet been applied
    const { data: legacy, error: legacyErr } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", LEGACY_APP_SETTINGS_KEY)
      .maybeSingle();

    if (legacyErr || !legacy?.value) return {};
    return parseBotStateValue(legacy.value);
  } catch {
    return {};
  }
}

export async function saveBotState(state: BotState): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const { error } = await supabaseAdmin.from(BOT_STATE_TABLE).upsert(
      {
        key: BOT_STATE_ROW_KEY,
        value: state,
        updated_at: nowIso,
      },
      { onConflict: "key" }
    );

    if (!error) return;

    // Fallback when migration has not yet been applied
    await supabaseAdmin.from("app_settings").upsert(
      {
        key: LEGACY_APP_SETTINGS_KEY,
        value: state,
        description: "State internal bot Telegram (timestamp saja)",
        updated_at: nowIso,
      },
      { onConflict: "key" }
    );
  } catch (err) {
    console.warn("[TG_BOT_STATE_SAVE_ERR]", err instanceof Error ? err.message : String(err));
  }
}
