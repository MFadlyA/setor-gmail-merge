import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  sanitizeInputText,
  isValidStrictGmail,
  checkRateLimit as checkKeyRateLimit,
  sanitizeErrorMessage,
} from "@/lib/security";
import { normalizeSecret, isValidBase32Secret } from "@/lib/totp";
import {
  encryptCredential,
  isCredentialEncryptionConfigured,
} from "@/lib/security/credential-crypto";
import { findActiveEmailRequestForCategory } from "@/lib/email-requests";

export interface DepositSubmissionContext {
  userId: string;
  userEmail?: string | null;
  userFullName?: string | null;
  bannedUntil?: string | null;
  body: Record<string, any> | null;
}

export interface DepositSubmissionResult {
  status: number;
  retryAfter?: string;
  payload: {
    success: boolean;
    insertedCount: number;
    insertedIds?: string[];
    categoryId?: "good" | "bebas";
    pricePerAccount?: number;
    requestId?: string;
    error?: string;
  };
}

/**
 * Shared server-side deposit validation & insertion logic used by BOTH:
 * - Web endpoint (`POST /api/user/deposits`)
 * - Telegram Mini App endpoint (`POST /api/telegram/miniapp/setor`)
 */
export async function processUserDepositSubmission(
  ctx: DepositSubmissionContext
): Promise<DepositSubmissionResult> {
  if (ctx.bannedUntil && new Date(ctx.bannedUntil).getTime() > Date.now()) {
    return {
      status: 403,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Akun Anda sedang diblokir dari melakukan transaksi.",
      },
    };
  }

  const userRate = checkKeyRateLimit(`deposit:${ctx.userId}`, 6, 60_000);
  if (!userRate.allowed) {
    return {
      status: 429,
      retryAfter: "60",
      payload: {
        success: false,
        insertedCount: 0,
        error: "Terlalu banyak permintaan setor dalam waktu singkat. Mohon tunggu 1 menit.",
      },
    };
  }

  const body = ctx.body;
  if (!body || typeof body !== "object") {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Payload permintaan tidak valid.",
      },
    };
  }

  const rawItemsInput = Array.isArray(body.items) ? body.items : null;
  const rawEmails = Array.isArray(body.emails)
    ? body.emails
    : rawItemsInput
    ? rawItemsInput.map((it: any) => it?.email)
    : [];

  if (rawEmails.length === 0 && (!rawItemsInput || rawItemsInput.length === 0)) {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Daftar email tidak boleh kosong.",
      },
    };
  }

  const entryCount = rawItemsInput ? rawItemsInput.length : rawEmails.length;
  if (entryCount > 10) {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Maksimal 10 Gmail per pengiriman setoran.",
      },
    };
  }

  const cleanCategory: "good" | "bebas" = body.categoryId === "bebas" ? "bebas" : "good";
  const rawPasswordInput =
    typeof body.password === "string" && body.password.trim()
      ? sanitizeInputText(body.password.trim(), 120)
      : undefined;
  const rawNoteInput =
    typeof body.note === "string" && body.note.trim()
      ? sanitizeInputText(body.note.trim(), 200)
      : undefined;

  const legacyNotePassword =
    !rawPasswordInput && rawNoteInput && /^Password:\s*/i.test(rawNoteInput)
      ? rawNoteInput.replace(/^Password:\s*/i, "").trim()
      : undefined;

  const cleanNote =
    rawNoteInput && !/^Password:\s*/i.test(rawNoteInput) ? rawNoteInput : undefined;
  const cleanContactInfo =
    typeof body.contact_info === "string" && body.contact_info.trim()
      ? sanitizeInputText(body.contact_info.trim(), 100)
      : undefined;

  let authoritativePrice = cleanCategory === "bebas" ? 1000 : 1500;
  let cmsDefaultPassword = "";
  const { data: cfgRow, error: cfgErr } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", "site_config")
    .maybeSingle();

  if (cfgRow?.value) {
    try {
      const parsed = typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
      if (parsed?.is_maintenance_mode) {
        return {
          status: 503,
          payload: {
            success: false,
            insertedCount: 0,
            error: parsed.maintenance_message || "Platform sedang dalam pemeliharaan sistem.",
          },
        };
      }
      if (parsed?.is_setor_active === false) {
        return {
          status: 403,
          payload: {
            success: false,
            insertedCount: 0,
            error: "Layanan Setor Gmail sedang dinonaktifkan sementara oleh Admin.",
          },
        };
      }
      const dbPrice = Number(
        cleanCategory === "bebas" ? parsed?.price_bebas : parsed?.price_per_gmail
      );
      if (Number.isFinite(dbPrice) && dbPrice >= 500 && dbPrice <= 100_000) {
        authoritativePrice = Math.floor(dbPrice);
      }
      if (typeof parsed?.default_password === "string" && parsed.default_password.trim()) {
        cmsDefaultPassword = sanitizeInputText(parsed.default_password.trim(), 120);
      }
    } catch {
      // handled by fail-closed check below when default password is needed
    }
  }

  // Fail closed when category `good` needs CMS default password but CMS value is missing/unreadable
  if (cleanCategory === "good" && !rawPasswordInput && !legacyNotePassword && (cfgErr || !cmsDefaultPassword)) {
    const anyItemMissingExplicitPw = !rawItemsInput || rawItemsInput.some(
      (it: any) => !(typeof it?.password === "string" && it.password.trim())
    );
    if (anyItemMissingExplicitPw) {
      return {
        status: 503,
        payload: {
          success: false,
          insertedCount: 0,
          error:
            "Konfigurasi password default CMS belum tersedia. Mohon hubungi Admin untuk mengisi default_password di CMS.",
        },
      };
    }
  }

  const fallbackBatchPassword =
    rawPasswordInput || legacyNotePassword || (cleanCategory === "good" ? cmsDefaultPassword : "");

  const rawPairs: Array<{ email: unknown; password: string | null; totp_secret: string | null }> =
    rawItemsInput
      ? rawItemsInput.map((it: any) => {
          const itemPass =
            typeof it?.password === "string" && it.password.trim()
              ? sanitizeInputText(it.password.trim(), 120)
              : fallbackBatchPassword || null;
          const rawSecret = typeof it?.totp_secret === "string" ? normalizeSecret(it.totp_secret) : "";
          return {
            email: it?.email,
            password: itemPass,
            totp_secret: rawSecret && isValidBase32Secret(rawSecret) ? rawSecret : null,
          };
        })
      : rawEmails.map((em: unknown) => ({
          email: em,
          password: fallbackBatchPassword || null,
          totp_secret: null,
        }));

  if (rawPairs.some((p) => !p.password)) {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Wajib mengisi password untuk setiap akun Gmail yang disetor.",
      },
    };
  }

  if (rawPairs.some((p) => !p.totp_secret)) {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Wajib memasukkan Secret Key 2FA (Winter 2FA) untuk setiap akun Gmail yang disetor.",
      },
    };
  }

  const baseCmsPrice = authoritativePrice;
  const activeEmailRequest = await findActiveEmailRequestForCategory(cleanCategory);
  const activeRequestId = activeEmailRequest ? activeEmailRequest.id : null;
  if (
    activeEmailRequest &&
    Number.isFinite(activeEmailRequest.price_per_account) &&
    activeEmailRequest.price_per_account >= 500 &&
    activeEmailRequest.price_per_account <= 100_000
  ) {
    authoritativePrice = Math.floor(activeEmailRequest.price_per_account);
  }

  await supabaseAdmin.from("deposit_categories").upsert(
    {
      id: cleanCategory,
      label: cleanCategory === "bebas" ? "Gmail Lama" : "Gmail Fresh",
      price: baseCmsPrice,
      is_active: true,
    },
    { onConflict: "id" }
  );

  const { data: existingProfile } = await supabaseAdmin
    .from("profiles")
    .select("id")
    .eq("id", ctx.userId)
    .maybeSingle();

  if (!existingProfile) {
    await supabaseAdmin.from("profiles").insert({
      id: ctx.userId,
      name:
        ctx.userFullName ||
        ctx.userEmail?.split("@")[0] ||
        "Pengguna",
      email: ctx.userEmail || `${ctx.userId}@setorgmail.local`,
      role: "User",
    });
  }

  const seenNormalized = new Set<string>();
  const credByNormalized = new Map<
    string,
    { password: string | null; totp_secret: string | null }
  >();
  const candidateRecords = rawPairs
    .filter((pair) => isValidStrictGmail(pair.email))
    .map((pair) => {
      const clean = sanitizeInputText(String(pair.email), 120).toLowerCase();
      const atIdx = clean.lastIndexOf("@");
      const normalized =
        atIdx !== -1 ? clean.slice(0, atIdx).replace(/\./g, "") + "@gmail.com" : clean;

      if (!credByNormalized.has(normalized)) {
        credByNormalized.set(normalized, {
          password: pair.password,
          totp_secret: pair.totp_secret,
        });
      }

      return {
        user_id: ctx.userId,
        gmail: clean,
        normalized_gmail: normalized,
        category_id: cleanCategory,
        status: "pending",
        amount: authoritativePrice,
        ...(activeRequestId ? { request_id: activeRequestId } : {}),
        ...(cleanContactInfo ? { contact_info: cleanContactInfo } : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
      };
    })
    .filter((rec: { normalized_gmail: string }) => {
      if (seenNormalized.has(rec.normalized_gmail)) return false;
      seenNormalized.add(rec.normalized_gmail);
      return true;
    });

  if (candidateRecords.length === 0) {
    return {
      status: 400,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Tidak ada email Gmail valid untuk disetor.",
      },
    };
  }

  const normalizedList = candidateRecords.map(
    (r: { normalized_gmail: string }) => r.normalized_gmail
  );
  const { data: existingRows } = await supabaseAdmin
    .from("deposits")
    .select("normalized_gmail")
    .in("normalized_gmail", normalizedList);

  const existingSet = new Set(
    (existingRows || []).map((row: { normalized_gmail?: string }) =>
      String(row.normalized_gmail || "").toLowerCase()
    )
  );

  const records = candidateRecords.filter(
    (r: { normalized_gmail: string }) => !existingSet.has(r.normalized_gmail.toLowerCase())
  );

  if (records.length === 0) {
    return {
      status: 409,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Semua akun Gmail tersebut sudah pernah disetorkan sebelumnya.",
      },
    };
  }

  // Fail closed: NEVER persist plaintext credentials when ENCRYPTION_KEY is missing/invalid
  if (!isCredentialEncryptionConfigured()) {
    console.error("[USER DEPOSITS ENCRYPTION_KEY MISSING]");
    return {
      status: 503,
      payload: {
        success: false,
        insertedCount: 0,
        error:
          "Enkripsi kredensial server belum aktif (ENCRYPTION_KEY tidak terkonfigurasi). Setoran ditolak demi keamanan.",
      },
    };
  }

  // Encrypt all credentials BEFORE inserting deposits so any crypto failure aborts cleanly
  const encryptedCredByNormalized = new Map<
    string,
    { password: string | null; totp_secret: string | null }
  >();
  try {
    for (const rec of records) {
      const normKey = String(rec.normalized_gmail || "").toLowerCase();
      const cred = credByNormalized.get(normKey);
      encryptedCredByNormalized.set(normKey, {
        password: cred?.password ? encryptCredential(cred.password) : null,
        totp_secret: cred?.totp_secret ? encryptCredential(cred.totp_secret) : null,
      });
    }
  } catch (encErr) {
    console.error(
      "[USER DEPOSITS CREDENTIAL ENCRYPT ERROR]",
      encErr instanceof Error ? encErr.message : String(encErr)
    );
    return {
      status: 503,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Gagal mengenkripsi kredensial akun setoran. Silakan hubungi Admin.",
      },
    };
  }

  const { data: inserted, error: insertErr } = await supabaseAdmin
    .from("deposits")
    .insert(records)
    .select("id, normalized_gmail");

  if (insertErr || !inserted || inserted.length === 0) {
    console.error("[USER DEPOSITS INSERT ERROR]", insertErr);
    return {
      status: 500,
      payload: {
        success: false,
        insertedCount: 0,
        error: sanitizeErrorMessage(insertErr, "Gagal menyimpan data setoran."),
      },
    };
  }

  const credentialRows = inserted.map((row: { id: string; normalized_gmail: string }) => {
    const cred = encryptedCredByNormalized.get(String(row.normalized_gmail || "").toLowerCase());
    return {
      deposit_id: row.id,
      password: cred?.password ?? null,
      totp_secret: cred?.totp_secret ?? null,
    };
  });

  const { error: credErr } = await supabaseAdmin
    .from("deposit_credentials")
    .upsert(credentialRows, { onConflict: "deposit_id" });

  if (credErr) {
    console.error("[USER DEPOSITS CREDENTIALS INSERT ERROR]", {
      depositIds: inserted.map((r: { id: string }) => r.id),
      error: credErr,
    });
    return {
      status: 500,
      payload: {
        success: false,
        insertedCount: 0,
        error: "Gagal menyimpan kredensial akun setoran. Silakan hubungi Admin.",
      },
    };
  }

  return {
    status: 200,
    payload: {
      success: true,
      insertedCount: inserted.length,
      insertedIds: inserted.map((r: { id: string }) => r.id),
      categoryId: cleanCategory,
      pricePerAccount: authoritativePrice,
      ...(activeRequestId ? { requestId: activeRequestId } : {}),
    },
  };
}
