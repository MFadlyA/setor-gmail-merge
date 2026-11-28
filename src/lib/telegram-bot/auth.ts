import crypto from "crypto";
import { getSupabaseAdminConfig, supabaseAdmin } from "@/lib/supabase/admin";
import { sanitizeInputText } from "@/lib/security";

const MAX_TELEGRAM_AUTH_AGE_SECONDS = 86_400; // 24 hours

export interface VerifiedTelegramIdentity {
  id: string;
  firstName: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
  authDate: number;
}

function timingSafeHexCompare(expectedHex: string, providedHex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(providedHex)) return false;
  try {
    const a = Buffer.from(expectedHex.toLowerCase(), "hex");
    const b = Buffer.from(providedHex.toLowerCase(), "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Verifies Telegram Login Widget payload using official algorithm:
 * secret_key = SHA256(bot_token)
 * hash = HMAC_SHA256(secret_key, data_check_string)
 */
export function verifyTelegramLoginWidget(
  rawFields: Record<string, unknown>,
  botToken: string
): { valid: boolean; identity?: VerifiedTelegramIdentity; error?: string } {
  if (!botToken) {
    return { valid: false, error: "Konfigurasi bot Telegram belum tersedia di server." };
  }

  const stringFields: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawFields)) {
    if (val === undefined || val === null) continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      stringFields[key] = String(val);
    }
  }

  const hash = stringFields.hash || "";
  const id = (stringFields.id || "").trim();
  const authDate = Number(stringFields.auth_date);

  if (!/^\d+$/.test(id) || !Number.isInteger(authDate) || authDate <= 0 || !hash) {
    return { valid: false, error: "Parameter otentikasi Telegram tidak lengkap." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (authDate > nowSec + 300 || nowSec - authDate > MAX_TELEGRAM_AUTH_AGE_SECONDS) {
    return { valid: false, error: "Sesi otentikasi Telegram telah kedaluwarsa (>24 jam)." };
  }

  const checkLines = Object.keys(stringFields)
    .filter((k) => k !== "hash")
    .sort()
    .map((k) => `${k}=${stringFields[k]}`);
  const dataCheckString = checkLines.join("\n");

  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const expectedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (!timingSafeHexCompare(expectedHash, hash)) {
    return { valid: false, error: "Tanda tangan kriptografi Telegram tidak sah." };
  }

  return {
    valid: true,
    identity: {
      id,
      firstName: sanitizeInputText(stringFields.first_name || "Pengguna", 80) || "Pengguna",
      lastName: stringFields.last_name
        ? sanitizeInputText(stringFields.last_name, 80)
        : undefined,
      username: stringFields.username
        ? sanitizeInputText(stringFields.username, 64)
        : undefined,
      photoUrl:
        stringFields.photo_url && /^https:\/\//i.test(stringFields.photo_url)
          ? stringFields.photo_url.slice(0, 500)
          : undefined,
      authDate,
    },
  };
}

/**
 * Verifies Telegram Mini App (WebApp) `initData` query string using official algorithm:
 * secret_key = HMAC_SHA256("WebAppData", bot_token)
 * hash = HMAC_SHA256(secret_key, data_check_string)
 */
export function verifyTelegramWebAppInitData(
  initData: string,
  botToken: string
): { valid: boolean; identity?: VerifiedTelegramIdentity; error?: string } {
  if (!botToken || typeof initData !== "string" || !initData.trim()) {
    return { valid: false, error: "Data sesi Mini App Telegram tidak ditemukan." };
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { valid: false, error: "Format initData Mini App tidak valid." };
  }

  const hash = params.get("hash") || "";
  const authDate = Number(params.get("auth_date"));
  const rawUser = params.get("user") || "";

  if (!hash || !Number.isInteger(authDate) || authDate <= 0 || !rawUser) {
    return { valid: false, error: "Sesi Mini App Telegram tidak valid." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (authDate > nowSec + 300 || nowSec - authDate > MAX_TELEGRAM_AUTH_AGE_SECONDS) {
    return { valid: false, error: "Sesi Mini App telah kedaluwarsa. Tutup lalu buka kembali Mini App." };
  }

  const pairs: Array<[string, string]> = [];
  params.forEach((value, key) => {
    if (key !== "hash") {
      pairs.push([key, value]);
    }
  });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (!timingSafeHexCompare(expectedHash, hash)) {
    return { valid: false, error: "Verifikasi tanda tangan Mini App gagal." };
  }

  let parsedUser: Record<string, unknown>;
  try {
    parsedUser = JSON.parse(rawUser) as Record<string, unknown>;
  } catch {
    return { valid: false, error: "Data profil Telegram Mini App tidak valid." };
  }

  const id = String(parsedUser?.id ?? "").trim();
  if (!/^\d+$/.test(id)) {
    return { valid: false, error: "ID pengguna Telegram tidak valid." };
  }

  return {
    valid: true,
    identity: {
      id,
      firstName:
        sanitizeInputText(String(parsedUser.first_name || "Pengguna"), 80) || "Pengguna",
      lastName: parsedUser.last_name
        ? sanitizeInputText(String(parsedUser.last_name), 80)
        : undefined,
      username: parsedUser.username
        ? sanitizeInputText(String(parsedUser.username), 64)
        : undefined,
      photoUrl:
        typeof parsedUser.photo_url === "string" && /^https:\/\//i.test(parsedUser.photo_url)
          ? parsedUser.photo_url.slice(0, 500)
          : undefined,
      authDate,
    },
  };
}

/**
 * Finds existing user linked to `telegram_chat_id`, or creates a new frictionless
 * Supabase user (`tg_<id>@tg.setorgmail.com`) with `telegram_chat_id` pre-linked.
 * Never persists or logs any password.
 */
export async function findOrCreateTelegramSupabaseUser(
  identity: VerifiedTelegramIdentity
): Promise<{
  ok: boolean;
  userId?: string;
  email?: string;
  name?: string;
  bannedUntil?: string | null;
  error?: string;
  status?: number;
}> {
  const tgChatId = identity.id;
  const fullName =
    [identity.firstName, identity.lastName].filter(Boolean).join(" ").trim() ||
    identity.username ||
    `Telegram ${tgChatId}`;
  const internalEmail = `tg_${tgChatId}@tg.setorgmail.com`;
  const nowIso = new Date().toISOString();

  // 1. Look up existing linked profile by `telegram_chat_id`
  const { data: byChatProfile, error: byChatErr } = await supabaseAdmin
    .from("profiles")
    .select("id, email, name")
    .eq("telegram_chat_id", tgChatId)
    .maybeSingle();

  if (!byChatErr && byChatProfile?.id) {
    const { data: authLookup, error: authLookupErr } =
      await supabaseAdmin.auth.admin.getUserById(String(byChatProfile.id));

    if (!authLookupErr && authLookup?.user) {
      const authUser = authLookup.user;
      if (authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now()) {
        return {
          ok: false,
          error: "Akun Anda sedang diblokir oleh Administrator.",
          status: 403,
        };
      }
      return {
        ok: true,
        userId: authUser.id,
        email: authUser.email || String(byChatProfile.email || internalEmail),
        name: String(byChatProfile.name || fullName),
        bannedUntil: authUser.banned_until,
      };
    }
  }

  // 2. Check if internal Telegram email profile already exists (e.g. previously unlinked or before migration)
  const { data: byEmailProfile } = await supabaseAdmin
    .from("profiles")
    .select("id, email, name")
    .eq("email", internalEmail)
    .maybeSingle();

  let resolvedUserId: string | null = byEmailProfile?.id ? String(byEmailProfile.id) : null;
  let resolvedEmail = internalEmail;

  if (resolvedUserId) {
    const { data: existingAuth } = await supabaseAdmin.auth.admin.getUserById(resolvedUserId);
    if (existingAuth?.user) {
      if (
        existingAuth.user.banned_until &&
        new Date(existingAuth.user.banned_until).getTime() > Date.now()
      ) {
        return {
          ok: false,
          error: "Akun Anda sedang diblokir oleh Administrator.",
          status: 403,
        };
      }
      resolvedEmail = existingAuth.user.email || internalEmail;
    } else {
      resolvedUserId = null;
    }
  }

  // 3. Create new Supabase Auth user with discarded cryptographic password
  if (!resolvedUserId) {
    const ephemeralPassword = `${crypto.randomBytes(32).toString("hex")}Aa1!`;
    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: internalEmail,
      password: ephemeralPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        name: fullName,
        ...(identity.photoUrl ? { avatar_url: identity.photoUrl } : {}),
        telegram_id: tgChatId,
        ...(identity.username ? { telegram_username: identity.username } : {}),
      },
    });

    if (createErr || !created?.user) {
      // Handle concurrent creation race
      const { data: raceProfile } = await supabaseAdmin
        .from("profiles")
        .select("id, email")
        .eq("email", internalEmail)
        .maybeSingle();

      if (!raceProfile?.id) {
        return {
          ok: false,
          error: "Gagal menyiapkan akun pengguna Telegram.",
          status: 500,
        };
      }
      resolvedUserId = String(raceProfile.id);
      resolvedEmail = String(raceProfile.email || internalEmail);
    } else {
      resolvedUserId = created.user.id;
      resolvedEmail = created.user.email || internalEmail;
    }
  }

  // 4. Ensure `profiles` & `wallets` rows exist and bind `telegram_chat_id`
  const profileUpsertPayload: Record<string, unknown> = {
    id: resolvedUserId,
    name: byEmailProfile?.name || fullName,
    email: resolvedEmail,
    ...(identity.photoUrl ? { avatar_url: identity.photoUrl } : {}),
    telegram_chat_id: tgChatId,
    telegram_linked_at: nowIso,
    notify_telegram: true,
    updated_at: nowIso,
  };

  const { error: profErr } = await supabaseAdmin
    .from("profiles")
    .upsert(profileUpsertPayload, { onConflict: "id" });

  if (profErr && /telegram_/i.test(profErr.message || "")) {
    // Fallback when migration 20261128_telegram_linking.sql has not been executed yet
    await supabaseAdmin.from("profiles").upsert(
      {
        id: resolvedUserId,
        name: byEmailProfile?.name || fullName,
        email: resolvedEmail,
        ...(identity.photoUrl ? { avatar_url: identity.photoUrl } : {}),
        updated_at: nowIso,
      },
      { onConflict: "id" }
    );
  }

  await supabaseAdmin.from("wallets").upsert(
    {
      user_id: resolvedUserId,
      balance: 0,
      minimum_withdrawal: 5000,
    },
    { onConflict: "user_id", ignoreDuplicates: true }
  );

  return {
    ok: true,
    userId: resolvedUserId,
    email: resolvedEmail,
    name: String(byEmailProfile?.name || fullName),
    bannedUntil: null,
  };
}

/**
 * Issues a real Supabase `{ access_token, refresh_token }` pair for a verified email
 * via Admin `generateLink` + stateless `/auth/v1/verify` call (never mutates singleton `supabaseAdmin`).
 */
export async function issueSupabaseSessionForEmail(email: string): Promise<{
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
}> {
  const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });

  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken) {
    return {
      ok: false,
      error: "Gagal menerbitkan token sesi masuk.",
    };
  }

  const { supabaseUrl, anonKey, apiKey } = getSupabaseAdminConfig();
  const verifyKey = anonKey || apiKey;

  const verifyRes = await fetch(`${supabaseUrl}/auth/v1/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: verifyKey,
    },
    body: JSON.stringify({
      token_hash: hashedToken,
      type: "magiclink",
    }),
  });

  const verifyJson = (await verifyRes.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    error_description?: string;
    msg?: string;
  } | null;

  if (!verifyRes.ok || !verifyJson?.access_token || !verifyJson?.refresh_token) {
    return {
      ok: false,
      error: verifyJson?.error_description || verifyJson?.msg || "Gagal memverifikasi sesi masuk.",
    };
  }

  return {
    ok: true,
    accessToken: verifyJson.access_token,
    refreshToken: verifyJson.refresh_token,
  };
}
