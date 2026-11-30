import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { sanitizeString } from "@/lib/security/sanitize";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { decryptCredential } from "@/lib/security/credential-crypto";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const { id: rawId } = await context.params;
    const id = sanitizeString(rawId, 100);
    if (!id) {
      return NextResponse.json(
        { success: false, error: "ID setoran tidak valid." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const field = body?.field;
    if (field !== "password" && field !== "totp_secret") {
      return NextResponse.json(
        { success: false, error: "Field kredensial tidak valid." },
        { status: 400 }
      );
    }

    const [{ data: deposit, error: fetchErr }, { data: cred }] = await Promise.all([
      supabaseAdmin
        .from("deposits")
        .select("id, gmail, category_id")
        .eq("id", id)
        .maybeSingle(),
      supabaseAdmin
        .from("deposit_credentials")
        .select("password, totp_secret")
        .eq("deposit_id", id)
        .maybeSingle(),
    ]);

    if (fetchErr || !deposit) {
      return NextResponse.json(
        { success: false, error: "Data setoran tidak ditemukan." },
        { status: 404 }
      );
    }

    let value: string | null = null;

    if (field === "password") {
      const direct = typeof cred?.password === "string" ? cred.password.trim() : "";

      if (direct && direct !== "-") {
        try {
          value = decryptCredential(direct);
        } catch (decErr) {
          console.error(
            "[ADMIN_DEPOSIT_REVEAL_DECRYPT_ERR]",
            decErr instanceof Error ? decErr.message : String(decErr)
          );
          return NextResponse.json(
            {
              success: false,
              error:
                "Gagal mendekripsi password setoran. Pastikan ENCRYPTION_KEY terpasang dan valid di server.",
            },
            { status: 500, headers: { "Cache-Control": "no-store" } }
          );
        }
      } else if ((deposit.category_id || "good") === "good") {
        const { data: cfgRow, error: cfgErr } = await supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", "site_config")
          .maybeSingle();
        let defaultPw = "";
        if (!cfgErr && cfgRow?.value) {
          try {
            const parsed =
              typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
            if (typeof parsed?.default_password === "string" && parsed.default_password.trim()) {
              defaultPw = parsed.default_password.trim();
            }
          } catch {}
        }
        if (!defaultPw) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Password setoran tidak tersimpan dan default_password di CMS belum dikonfigurasi.",
            },
            { status: 503, headers: { "Cache-Control": "no-store" } }
          );
        }
        value = defaultPw;
      }
    } else {
      const direct =
        typeof cred?.totp_secret === "string" ? cred.totp_secret.trim() : "";
      if (direct && direct !== "-") {
        try {
          value = decryptCredential(direct);
        } catch (decErr) {
          console.error(
            "[ADMIN_DEPOSIT_REVEAL_DECRYPT_ERR]",
            decErr instanceof Error ? decErr.message : String(decErr)
          );
          return NextResponse.json(
            {
              success: false,
              error:
                "Gagal mendekripsi secret 2FA setoran. Pastikan ENCRYPTION_KEY terpasang dan valid di server.",
            },
            { status: 500, headers: { "Cache-Control": "no-store" } }
          );
        }
      }
    }

    await logAuditEvent({
      event: "ADMIN_CREDENTIAL_ACCESS",
      severity: "INFO",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      targetId: deposit.id,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: field === "password" ? "REVEAL_PASSWORD" : "REVEAL_SECRET",
        field,
        gmail: deposit.gmail,
      },
    });

    return NextResponse.json(
      {
        success: true,
        id: deposit.id,
        field,
        value,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[ADMIN_DEPOSIT_REVEAL_ERROR]", err);
    return NextResponse.json(
      { success: false, error: "Gagal membuka kredensial setoran." },
      { status: 500 }
    );
  }
}
