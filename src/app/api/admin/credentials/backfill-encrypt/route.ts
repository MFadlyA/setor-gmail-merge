import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { logAuditEvent } from "@/lib/security/audit-logger";
import {
  encryptCredential,
  isCredentialEncryptionConfigured,
  isEncryptedCredential,
} from "@/lib/security/credential-crypto";

export const dynamic = "force-dynamic";

function needsEncryption(val: unknown): val is string {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed === "-") return false;
  return !isEncryptedCredential(trimmed);
}

/**
 * One-time admin backfill endpoint: encrypts legacy plaintext rows in `deposit_credentials`
 * into `v1:<iv>:<ciphertext>:<tag>` (AES-256-GCM) in bounded batches.
 * Never returns or logs credential values.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  if (!isCredentialEncryptionConfigured()) {
    return NextResponse.json(
      {
        success: false,
        error:
          "ENCRYPTION_KEY belum terpasang atau tidak valid (harus 32-byte base64). Backfill dibatalkan.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawBatchSize = Number(body?.batchSize);
    const batchSize =
      Number.isFinite(rawBatchSize) && rawBatchSize >= 1
        ? Math.min(200, Math.floor(rawBatchSize))
        : 100;

    // Fetch a window of rows that still have at least one non-v1 non-null credential
    const { data: candidates, error: fetchErr } = await supabaseAdmin
      .from("deposit_credentials")
      .select("deposit_id, password, totp_secret")
      .or(
        "and(password.not.is.null,password.neq.-,password.not.like.v1:%),and(totp_secret.not.is.null,totp_secret.neq.-,totp_secret.not.like.v1:%)"
      )
      .order("deposit_id", { ascending: true })
      .limit(batchSize);

    if (fetchErr) {
      console.error("[CREDENTIAL_BACKFILL_FETCH_ERR]", fetchErr.message);
      return NextResponse.json(
        { success: false, error: "Gagal membaca baris deposit_credentials." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rows = Array.isArray(candidates) ? candidates : [];
    let encryptedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const row of rows) {
      const depositId = String(row.deposit_id || "");
      if (!depositId) {
        skippedCount++;
        continue;
      }

      const updatePayload: Record<string, string> = {};
      try {
        if (needsEncryption(row.password)) {
          updatePayload.password = encryptCredential(row.password.trim());
        }
        if (needsEncryption(row.totp_secret)) {
          updatePayload.totp_secret = encryptCredential(row.totp_secret.trim());
        }
      } catch {
        failedCount++;
        continue;
      }

      if (Object.keys(updatePayload).length === 0) {
        skippedCount++;
        continue;
      }

      const { error: updErr } = await supabaseAdmin
        .from("deposit_credentials")
        .update(updatePayload)
        .eq("deposit_id", depositId);

      if (updErr) {
        failedCount++;
      } else {
        encryptedCount++;
      }
    }

    // Count approximate remaining rows still needing encryption
    const { count: remainingCount } = await supabaseAdmin
      .from("deposit_credentials")
      .select("deposit_id", { count: "exact", head: true })
      .or(
        "and(password.not.is.null,password.neq.-,password.not.like.v1:%),and(totp_secret.not.is.null,totp_secret.neq.-,totp_secret.not.like.v1:%)"
      );

    await logAuditEvent({
      event: "ADMIN_CREDENTIAL_ACCESS",
      severity: "WARNING",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "BACKFILL_ENCRYPT_CREDENTIALS",
        batchSize,
        scanned: rows.length,
        encryptedCount,
        skippedCount,
        failedCount,
        remainingCount: remainingCount ?? 0,
      },
    });

    return NextResponse.json(
      {
        success: true,
        scanned: rows.length,
        encryptedCount,
        skippedCount,
        failedCount,
        remainingCount: remainingCount ?? 0,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[CREDENTIAL_BACKFILL_ERR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal menjalankan backfill enkripsi kredensial." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
