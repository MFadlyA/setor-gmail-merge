import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  sanitizeInputText,
  isValidStrictGmail,
  checkRateLimit as checkKeyRateLimit,
  sanitizeErrorMessage,
} from "@/lib/security";
import { normalizeSecret, isValidBase32Secret } from "@/lib/totp";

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
  let cmsDefaultPassword = "winter1212";
  const { data: cfgRow } = await supabaseAdmin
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
      // fallback to defaults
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

  await supabaseAdmin.from("setor_categories").upsert(
    {
      id: cleanCategory,
      label: cleanCategory === "bebas" ? "Gmail Lama" : "Gmail Fresh",
      price: authoritativePrice,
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
  const candidateRecords = rawPairs
    .filter((pair) => isValidStrictGmail(pair.email))
    .map((pair) => {
      const clean = sanitizeInputText(String(pair.email), 120).toLowerCase();
      const atIdx = clean.lastIndexOf("@");
      const normalized =
        atIdx !== -1 ? clean.slice(0, atIdx).replace(/\./g, "") + "@gmail.com" : clean;

      return {
        user_id: ctx.userId,
        gmail: clean,
        normalized_gmail: normalized,
        password: pair.password,
        totp_secret: pair.totp_secret,
        category_id: cleanCategory,
        status: "pending",
        amount: authoritativePrice,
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

  let { data: inserted, error: insertErr } = await supabaseAdmin
    .from("deposits")
    .insert(records)
    .select("id");

  const missingCols = new Set<string>();
  for (
    let attempt = 0;
    attempt < 3 && insertErr && /totp_secret|password|contact_info/i.test(insertErr.message || "");
    attempt++
  ) {
    const errMsg = insertErr.message || "";
    if (/totp_secret/i.test(errMsg)) missingCols.add("totp_secret");
    if (/password/i.test(errMsg)) missingCols.add("password");
    if (/contact_info/i.test(errMsg)) missingCols.add("contact_info");

    const legacyRecords = records.map(({ password, totp_secret, contact_info, ...rest }: any) => {
      const noteParts: string[] = [];
      if (rest.note) noteParts.push(rest.note);
      if (missingCols.has("password") && password) noteParts.push(`Password: ${password}`);
      if (missingCols.has("totp_secret") && totp_secret) noteParts.push(`2FA: ${totp_secret}`);
      if (missingCols.has("contact_info") && contact_info)
        noteParts.push(`Kontak: ${contact_info}`);
      return {
        ...rest,
        ...(missingCols.has("password") ? {} : { password }),
        ...(missingCols.has("totp_secret") ? {} : { totp_secret }),
        ...(missingCols.has("contact_info") || !contact_info ? {} : { contact_info }),
        ...(noteParts.length > 0 ? { note: noteParts.join(" | ") } : {}),
      };
    });

    const retry = await supabaseAdmin.from("deposits").insert(legacyRecords).select("id");
    inserted = retry.data;
    insertErr = retry.error;
  }

  if (insertErr) {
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

  return {
    status: 200,
    payload: {
      success: true,
      insertedCount: inserted?.length || records.length,
      insertedIds: (inserted || []).map((r: { id: string }) => r.id),
      categoryId: cleanCategory,
      pricePerAccount: authoritativePrice,
    },
  };
}
