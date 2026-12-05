import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { logAuditEvent } from "@/lib/security/audit-logger";
import {
  decryptCredential,
  encryptCredential,
  isCredentialEncryptionConfigured,
} from "@/lib/security/credential-crypto";
import { isValidStrictGmail } from "@/lib/security";
import { isValidBase32Secret, normalizeSecret } from "@/lib/totp";
import {
  readVaultEntries,
  writeVaultEntries,
  type StoredVaultEntry,
} from "@/lib/security/totp-vault-store";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 1000;
const MAX_FETCH_PAGES = 20;

async function fetchAllRows<T>(
  queryPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 0; page < MAX_FETCH_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await queryPage(from, to);
    if (error) {
      throw new Error(error.message || "Failed to fetch rows");
    }
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return all;
}

interface DepositRow {
  id: string;
  gmail: string;
  category_id: string | null;
  status: string | null;
  check_status: string | null;
  created_at: string;
}

interface CredentialRow {
  deposit_id: string;
  totp_secret: string | null;
}

interface AdminVaultTotpItem {
  id: string;
  depositId: string | null;
  gmail: string;
  secret: string;
  status: string;
  checkStatus: string | null;
  categoryId: string | null;
  source: "deposit" | "user_setor" | "admin_manual";
  createdAt: string;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const [deposits, credentials, vaultEntries] = await Promise.all([
      fetchAllRows<DepositRow>((from, to) =>
        supabaseAdmin
          .from("deposits")
          .select("id, gmail, category_id, status, check_status, created_at")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<CredentialRow>((from, to) =>
        supabaseAdmin
          .from("deposit_credentials")
          .select("deposit_id, totp_secret")
          .not("totp_secret", "is", null)
          .order("deposit_id", { ascending: true })
          .range(from, to)
      ),
      readVaultEntries(),
    ]);

    const secretByDepositId = new Map<string, string>();
    let decryptErrors = 0;

    for (const row of credentials) {
      const raw = typeof row.totp_secret === "string" ? row.totp_secret.trim() : "";
      if (!raw || raw === "-") continue;
      try {
        const plain = decryptCredential(raw);
        const normalized = normalizeSecret(plain);
        if (normalized && isValidBase32Secret(normalized)) {
          secretByDepositId.set(row.deposit_id, normalized);
        }
      } catch {
        decryptErrors += 1;
      }
    }

    const byGmail = new Map<string, AdminVaultTotpItem>();

    // 1. Deposited accounts (authoritative DB credentials)
    for (const d of deposits) {
      const secret = secretByDepositId.get(d.id);
      if (!secret) continue;
      const key = d.gmail.toLowerCase().trim();
      if (!byGmail.has(key)) {
        byGmail.set(key, {
          id: d.id,
          depositId: d.id,
          gmail: d.gmail,
          secret,
          status: d.status || "pending",
          checkStatus: d.check_status || null,
          categoryId: d.category_id || "good",
          source: "deposit",
          createdAt: d.created_at,
        });
      }
    }

    // 2. Live vault entries (added by users on /setor before submit, or added manually by admin)
    for (const entry of vaultEntries) {
      const key = entry.email.toLowerCase().trim();
      if (byGmail.has(key)) continue;
      try {
        const plain = decryptCredential(entry.secret_enc);
        const normalized = normalizeSecret(plain);
        if (normalized && isValidBase32Secret(normalized)) {
          byGmail.set(key, {
            id: `vault:${key}`,
            depositId: null,
            gmail: key,
            secret: normalized,
            status: entry.source === "admin_manual" ? "manual" : "draft",
            checkStatus: null,
            categoryId: null,
            source: entry.source,
            createdAt: entry.updated_at || new Date().toISOString(),
          });
        }
      } catch {
        decryptErrors += 1;
      }
    }

    const accounts = Array.from(byGmail.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    await logAuditEvent({
      event: "ADMIN_CREDENTIAL_ACCESS",
      severity: "INFO",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "LIST_TOTP_VAULT",
        count: accounts.length,
        decryptErrors,
      },
    });

    return NextResponse.json(
      {
        success: true,
        adminEmail: auth.user?.email || null,
        count: accounts.length,
        decryptErrors,
        accounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[ADMIN_TOTP_VAULT_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal memuat daftar 2FA dari database." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  if (!isCredentialEncryptionConfigured()) {
    return NextResponse.json(
      { success: false, error: "ENCRYPTION_KEY belum dikonfigurasi di server." },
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
        added_by: auth.user?.email || auth.user?.id || "admin",
        source: "admin_manual",
        updated_at: nowIso,
      },
      ...existing.filter((e) => e.email.toLowerCase() !== email),
    ];

    await writeVaultEntries(next);

    return NextResponse.json(
      {
        success: true,
        account: {
          id: `vault:${email}`,
          depositId: null,
          gmail: email,
          secret: rawSecret,
          status: "manual",
          checkStatus: null,
          categoryId: null,
          source: "admin_manual",
          createdAt: nowIso,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[ADMIN_TOTP_VAULT_POST_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal menambahkan 2FA manual." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email) {
      return NextResponse.json(
        { success: false, error: "Email wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await readVaultEntries();
    const next = existing.filter((e) => e.email.toLowerCase() !== email);
    await writeVaultEntries(next);

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[ADMIN_TOTP_VAULT_DELETE_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal menghapus entri 2FA." },
      { status: 500 }
    );
  }
}
