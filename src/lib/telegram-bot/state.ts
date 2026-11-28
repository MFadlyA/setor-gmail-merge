import { supabaseAdmin } from "@/lib/supabase/admin";

const BOT_STATE_KEY = "telegram_bot_state";

export interface BotState {
  last_activity_flush_at?: string;
  last_mda_check_at?: string;
  last_mda_low_alert_at?: string;
  last_queue_alert_at?: string;
  last_daily_summary_date?: string;
  last_anomaly_scan_at?: string;
  anomaly_sent_map?: Record<string, string>;
}

export async function loadBotState(): Promise<BotState> {
  try {
    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", BOT_STATE_KEY)
      .maybeSingle();

    if (error || !data?.value) return {};
    const parsed = typeof data.value === "string" ? JSON.parse(data.value) : data.value;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as BotState;
  } catch {
    return {};
  }
}

export async function saveBotState(state: BotState): Promise<void> {
  try {
    await supabaseAdmin.from("app_settings").upsert(
      {
        key: BOT_STATE_KEY,
        value: state,
        description: "State internal bot Telegram (timestamp saja)",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
  } catch (err) {
    console.warn("[TG_BOT_STATE_SAVE_ERR]", err instanceof Error ? err.message : String(err));
  }
}
