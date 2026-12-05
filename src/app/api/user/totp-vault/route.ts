import { NextRequest, NextResponse } from "next/server";
import { requireActiveUserAuth } from "@/lib/auth-helpers";
import { validateCsrf } from "@/lib/security/csrf";
import { checkRateLimit as checkIpRateLimit } from "@/lib/security/rate-limiter";
import { isValidStrictGmail } from "@/lib/security";
import { isValidBase32Secret, normalizeSecret } from "@/lib/totp";
import {
  encryptCredential,
  isCredentialEncryptionConfigured,
} from "@/lib/security/credential-crypto";
import {
  readVaultEntries,
  writeVaultEntries,
  type StoredVaultEntry,
} from "@/lib/security/totp-vault-store";

export const dynamic = "force-dynamic";

/**
 * POST /api/user/totp-vault
 * Write-only endpoint for authenticated users on /setor: whenever a user enters
 * a 2FA Secret Key, encrypts it with AES-256-GCM and stores it so it appears
 * immediately in the admin-only 2FA vault (2fa.setorgmail.com).
 */
export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const ipRate = checkIpRateLimit(req, { maxRequests: 30, windowMs: 60_000 }, "user_totp_vault_ip");
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak permintaan. Mohon tunggu sebentar." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  const auth = await requireActiveUserAuth(req);
  if (!auth.authorized) return auth.response;

  if (!isCredentialEncryptionConfigured()) {
    return NextResponse.json(
      { success: false, error: "Enkripsi server belum dikonfigurasi." },
      { status: 500 }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const rawSecret = typeof body?.secret === "string" ? normalizeSecret(body.secret) : "";

    if (!isValidStrictGmail(email)) {
      return NextResponse.json(
        { success: false, error: "Format alamat Gmail tidak valid." },
        { status: 400 }
      );
    }

    if (!rawSecret || !isValidBase32Secret(rawSecret)) {
      return NextResponse.json(
        { success: false, error: "Format Secret Key 2FA (Base32) tidak valid." },
        { status: 400 }
      );
    }

    const encrypted = encryptCredential(rawSecret);
    const existing = await readVaultEntries();
    const nowIso = new Date().toISOString();

    const next: StoredVaultEntry[] = [
      {
        email,
        secret_enc: encrypted,
        added_by: auth.user.email || auth.user.id,
        source: "user_setor",
        updated_at: nowIso,
      },
      ...existing.filter((e) => e.email.toLowerCase() !== email),
    ];

    await writeVaultEntries(next);

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[USER_TOTP_VAULT_POST_ERR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal menyimpan kode 2FA." },
      { status: 500 }
    );
  }
}
