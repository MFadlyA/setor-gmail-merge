import { supabaseAdmin } from "@/lib/supabase/admin";

export const VAULT_KEY_PREFIX = "winter_2fa_vault:";
export const LEGACY_VAULT_SETTINGS_KEY = "winter_2fa_vault_entries";
const MAX_VAULT_ROWS = 1000;

export interface StoredVaultEntry {
  email: string;
  secret_enc: string;
  added_by?: string | null;
  source: "user_setor" | "admin_manual";
  updated_at: string;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

function vaultRowKey(email: string): string {
  return `${VAULT_KEY_PREFIX}${normalizeEmailKey(email)}`;
}

function parseVaultEntry(raw: unknown, fallbackUpdatedAt?: string): StoredVaultEntry | null {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof (parsed as StoredVaultEntry).email !== "string" ||
      typeof (parsed as StoredVaultEntry).secret_enc !== "string"
    ) {
      return null;
    }
    const item = parsed as StoredVaultEntry;
    const cleanEmail = normalizeEmailKey(item.email);
    if (!cleanEmail || !item.secret_enc) return null;
    return {
      email: cleanEmail,
      secret_enc: item.secret_enc,
      added_by: typeof item.added_by === "string" ? item.added_by : null,
      source: item.source === "admin_manual" ? "admin_manual" : "user_setor",
      updated_at:
        typeof item.updated_at === "string" && item.updated_at
          ? item.updated_at
          : fallbackUpdatedAt || new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

function parseLegacyEntries(raw: unknown): StoredVaultEntry[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    const entries: StoredVaultEntry[] = [];
    for (const item of parsed) {
      const valid = parseVaultEntry(item);
      if (valid) entries.push(valid);
    }
    return entries;
  } catch {
    return [];
  }
}

export async function readVaultEntries(): Promise<StoredVaultEntry[]> {
  const [perRowResult, legacyResult] = await Promise.all([
    supabaseAdmin
      .from("app_settings")
      .select("key, value, updated_at")
      .like("key", `${VAULT_KEY_PREFIX}%`)
      .order("updated_at", { ascending: false })
      .limit(MAX_VAULT_ROWS),
    supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", LEGACY_VAULT_SETTINGS_KEY)
      .maybeSingle(),
  ]);

  const byEmail = new Map<string, StoredVaultEntry>();

  // 1. Backward-compatible legacy JSON array row
  if (legacyResult.data?.value) {
    for (const entry of parseLegacyEntries(legacyResult.data.value)) {
      byEmail.set(entry.email, entry);
    }
  }

  // 2. Atomic per-email rows take precedence over legacy array entries
  if (Array.isArray(perRowResult.data)) {
    for (const row of perRowResult.data) {
      const entry = parseVaultEntry(
        row.value,
        typeof row.updated_at === "string" ? row.updated_at : undefined
      );
      if (entry) {
        byEmail.set(entry.email, entry);
      }
    }
  }

  return Array.from(byEmail.values()).sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

/**
 * Atomically upserts a single email's encrypted 2FA vault record into its own
 * `app_settings` row (`winter_2fa_vault:<email>`), avoiding read-modify-write
 * race conditions across concurrent users or admin actions.
 */
export async function upsertVaultEntry(entry: StoredVaultEntry): Promise<void> {
  const cleanEmail = normalizeEmailKey(entry.email);
  const updatedAt = entry.updated_at || new Date().toISOString();
  const payload: StoredVaultEntry = {
    email: cleanEmail,
    secret_enc: entry.secret_enc,
    added_by: entry.added_by ?? null,
    source: entry.source === "admin_manual" ? "admin_manual" : "user_setor",
    updated_at: updatedAt,
  };

  const { error } = await supabaseAdmin.from("app_settings").upsert(
    {
      key: vaultRowKey(cleanEmail),
      value: JSON.stringify(payload),
      updated_at: updatedAt,
    },
    { onConflict: "key" }
  );

  if (error) {
    throw new Error(error.message || "Gagal menyimpan data 2FA vault");
  }
}

/**
 * Deletes a vault entry's per-email row and cleans it from the legacy JSON
 * array row if still present.
 */
export async function deleteVaultEntry(email: string): Promise<void> {
  const cleanEmail = normalizeEmailKey(email);
  if (!cleanEmail) return;

  const { error: deleteErr } = await supabaseAdmin
    .from("app_settings")
    .delete()
    .eq("key", vaultRowKey(cleanEmail));

  if (deleteErr) {
    throw new Error(deleteErr.message || "Gagal menghapus data 2FA vault");
  }

  const { data: legacyData } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", LEGACY_VAULT_SETTINGS_KEY)
    .maybeSingle();

  if (!legacyData?.value) return;

  const legacyEntries = parseLegacyEntries(legacyData.value);
  const remaining = legacyEntries.filter((item) => item.email !== cleanEmail);
  if (remaining.length === legacyEntries.length) return;

  if (remaining.length === 0) {
    await supabaseAdmin
      .from("app_settings")
      .delete()
      .eq("key", LEGACY_VAULT_SETTINGS_KEY);
    return;
  }

  const { error: legacyUpdateErr } = await supabaseAdmin.from("app_settings").upsert(
    {
      key: LEGACY_VAULT_SETTINGS_KEY,
      value: JSON.stringify(remaining),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );

  if (legacyUpdateErr) {
    throw new Error(legacyUpdateErr.message || "Gagal memperbarui data 2FA vault");
  }
}
