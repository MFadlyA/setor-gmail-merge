import { supabaseAdmin } from "@/lib/supabase/admin";

export const VAULT_SETTINGS_KEY = "winter_2fa_vault_entries";
const MAX_VAULT_ENTRIES = 500;

export interface StoredVaultEntry {
  email: string;
  secret_enc: string;
  added_by?: string | null;
  source: "user_setor" | "admin_manual";
  updated_at: string;
}

export async function readVaultEntries(): Promise<StoredVaultEntry[]> {
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", VAULT_SETTINGS_KEY)
    .maybeSingle();

  if (!data?.value) return [];
  try {
    const parsed = typeof data.value === "string" ? JSON.parse(data.value) : data.value;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredVaultEntry =>
        Boolean(
          item &&
            typeof item.email === "string" &&
            typeof item.secret_enc === "string"
        )
    );
  } catch {
    return [];
  }
}

export async function writeVaultEntries(entries: StoredVaultEntry[]): Promise<void> {
  const trimmed = entries.slice(0, MAX_VAULT_ENTRIES);
  const { error } = await supabaseAdmin.from("app_settings").upsert(
    {
      key: VAULT_SETTINGS_KEY,
      value: JSON.stringify(trimmed),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  if (error) {
    throw new Error(error.message || "Gagal menyimpan data 2FA vault");
  }
}
