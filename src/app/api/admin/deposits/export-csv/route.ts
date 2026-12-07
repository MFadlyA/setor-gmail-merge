import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { decryptCredential } from "@/lib/security/credential-crypto";
import { normalizeSecret } from "@/lib/totp";

export const dynamic = "force-dynamic";

const MAX_EXPORT_IDS = 2000;
const CHUNK_SIZE = 200;

interface DepositExportRow {
  id: string;
  gmail: string;
  category_id: string | null;
  created_at: string;
}

interface CredentialExportRow {
  deposit_id: string;
  password: string | null;
  totp_secret: string | null;
}

function escapeCsvCell(value: unknown, preserveLiteral = false): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (!preserveLiteral && /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatWibDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return iso;
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json().catch(() => null);
    const rawIds: unknown[] = Array.isArray(body?.ids) ? body.ids : [];
    const cleanIds: string[] = [];
    const seen = new Set<string>();
    for (const raw of rawIds) {
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > 100 || seen.has(trimmed)) continue;
      seen.add(trimmed);
      cleanIds.push(trimmed);
      if (cleanIds.length >= MAX_EXPORT_IDS) break;
    }

    if (cleanIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Tidak ada data setoran untuk diekspor." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Fetch CMS default_password fallback for Gmail Fresh rows
    let cmsDefaultPassword = "";
    try {
      const { data: cfgRow } = await supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", "site_config")
        .maybeSingle();
      if (cfgRow?.value) {
        const parsed = typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
        if (typeof parsed?.default_password === "string" && parsed.default_password.trim()) {
          cmsDefaultPassword = parsed.default_password.trim();
        }
      }
    } catch {
      // ignore optional fallback read error
    }

    const depositsById = new Map<string, DepositExportRow>();
    const credsByDepositId = new Map<string, CredentialExportRow>();

    for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
      const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
      const [depRes, credRes] = await Promise.all([
        supabaseAdmin
          .from("deposits")
          .select("id, gmail, category_id, created_at")
          .in("id", chunk),
        supabaseAdmin
          .from("deposit_credentials")
          .select("deposit_id, password, totp_secret")
          .in("deposit_id", chunk),
      ]);

      if (depRes.error) {
        throw new Error(depRes.error.message || "Gagal membaca data setoran.");
      }
      for (const d of (depRes.data || []) as DepositExportRow[]) {
        depositsById.set(d.id, d);
      }
      for (const c of (credRes.data || []) as CredentialExportRow[]) {
        credsByDepositId.set(c.deposit_id, c);
      }
    }

    const headers = [
      "Gmail Disetor",
      "Jenis Gmail",
      "Kode 2FA",
      "Password Gmail",
      "Waktu Disetor",
    ];

    const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];
    let exportedCount = 0;

    for (const id of cleanIds) {
      const deposit = depositsById.get(id);
      if (!deposit) continue;

      const cred = credsByDepositId.get(id);
      const isBebas = (deposit.category_id || "good").toLowerCase() === "bebas";
      const jenisGmail = isBebas ? "Gmail Bebas" : "Gmail Fresh";

      let plainTotp = "";
      const rawTotp = typeof cred?.totp_secret === "string" ? cred.totp_secret.trim() : "";
      if (rawTotp && rawTotp !== "-") {
        try {
          plainTotp = normalizeSecret(decryptCredential(rawTotp));
        } catch {
          plainTotp = "";
        }
      }

      let plainPassword = "";
      const rawPw = typeof cred?.password === "string" ? cred.password.trim() : "";
      if (rawPw && rawPw !== "-") {
        try {
          plainPassword = decryptCredential(rawPw);
        } catch {
          plainPassword = "";
        }
      } else if (!isBebas && cmsDefaultPassword) {
        plainPassword = cmsDefaultPassword;
      }

      const waktuDisetor = formatWibDateTime(deposit.created_at);

      lines.push(
        [
          escapeCsvCell(deposit.gmail, false),
          escapeCsvCell(jenisGmail, false),
          escapeCsvCell(plainTotp, true),
          escapeCsvCell(plainPassword, true),
          escapeCsvCell(waktuDisetor, false),
        ].join(",")
      );
      exportedCount += 1;
    }

    await logAuditEvent({
      event: "ADMIN_CREDENTIAL_ACCESS",
      severity: "INFO",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "EXPORT_DEPOSITS_CSV",
        count: exportedCount,
      },
    });

    const csvContent = "\uFEFF" + lines.join("\r\n");

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="antrean-setoran.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error(
      "[ADMIN_EXPORT_CSV_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { success: false, error: "Gagal mengekspor CSV setoran." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
