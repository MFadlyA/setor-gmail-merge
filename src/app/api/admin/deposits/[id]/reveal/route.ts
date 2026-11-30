import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { sanitizeString } from "@/lib/security/sanitize";
import { logAuditEvent } from "@/lib/security/audit-logger";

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

    const { data: deposit, error: fetchErr } = await supabaseAdmin
      .from("deposits")
      .select("id, gmail, category_id, password, totp_secret, note")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr || !deposit) {
      return NextResponse.json(
        { success: false, error: "Data setoran tidak ditemukan." },
        { status: 404 }
      );
    }

    const rawNote = typeof deposit.note === "string" ? deposit.note.trim() : "";
    let value: string | null = null;

    if (field === "password") {
      const direct = typeof deposit.password === "string" ? deposit.password.trim() : "";
      const noteMatch = rawNote.match(/Password:\s*([^|]+)/i);
      const fromNote = noteMatch ? noteMatch[1].trim() : "";

      if (direct && direct !== "-") {
        value = direct;
      } else if (fromNote && fromNote !== "-") {
        value = fromNote;
      } else if ((deposit.category_id || "good") === "good") {
        const { data: cfgRow } = await supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", "site_config")
          .maybeSingle();
        let defaultPw = "winter1212";
        if (cfgRow?.value) {
          try {
            const parsed =
              typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
            if (parsed?.default_password) defaultPw = String(parsed.default_password);
          } catch {}
        }
        value = defaultPw;
      }
    } else {
      const direct =
        typeof deposit.totp_secret === "string" ? deposit.totp_secret.trim() : "";
      const noteMatch = rawNote.match(/2FA:\s*([A-Za-z2-7\s-]+)/i);
      const fromNote = noteMatch ? noteMatch[1].trim() : "";
      if (direct && direct !== "-") {
        value = direct;
      } else if (fromNote && fromNote !== "-") {
        value = fromNote;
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
