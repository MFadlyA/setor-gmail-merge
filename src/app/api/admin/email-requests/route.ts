import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { sanitizeInputText } from "@/lib/security";
import {
  type EmailRequestCategoryId,
  getEmailRequestCategoryLabel,
  isMissingEmailRequestsTableError,
} from "@/lib/email-requests";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeCategory(raw: unknown): EmailRequestCategoryId | null {
  if (raw === "good" || raw === "bebas") return raw;
  return null;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const { data, error } = await supabaseAdmin
      .from("email_requests")
      .select(
        "id, category_id, quantity, fulfilled_count, price_per_account, status, note, created_by, created_at, updated_at"
      )
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingEmailRequestsTableError(error)) {
        return NextResponse.json({
          success: true,
          migrationPending: true,
          requests: [],
        });
      }
      throw error;
    }

    const sorted = (data || []).sort((a: any, b: any) => {
      if (a.status === "active" && b.status !== "active") return -1;
      if (a.status !== "active" && b.status === "active") return 1;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });

    return NextResponse.json(
      {
        success: true,
        requests: sorted,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[ADMIN_EMAIL_REQUESTS_GET_ERR]", err);
    return NextResponse.json(
      { success: false, error: "Gagal memuat daftar request email." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Payload request tidak valid." },
        { status: 400 }
      );
    }

    const categoryId = normalizeCategory((body as Record<string, unknown>).category_id);
    if (!categoryId) {
      return NextResponse.json(
        { success: false, error: "Kategori tidak valid. Pilih Gmail Fresh (good) atau Gmail Lama (bebas)." },
        { status: 400 }
      );
    }

    const quantity = Math.floor(Number((body as Record<string, unknown>).quantity));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 100_000) {
      return NextResponse.json(
        { success: false, error: "Target jumlah akun harus antara 1 hingga 100.000." },
        { status: 400 }
      );
    }

    const pricePerAccount = Math.floor(Number((body as Record<string, unknown>).price_per_account));
    if (!Number.isFinite(pricePerAccount) || pricePerAccount < 500 || pricePerAccount > 100_000) {
      return NextResponse.json(
        { success: false, error: "Harga khusus per akun harus antara Rp 500 hingga Rp 100.000." },
        { status: 400 }
      );
    }

    const rawNote = (body as Record<string, unknown>).note;
    const cleanNote =
      typeof rawNote === "string" && rawNote.trim()
        ? sanitizeInputText(rawNote.trim(), 200)
        : null;

    const nowIso = new Date().toISOString();

    // Ensure referenced deposit_categories row exists
    await supabaseAdmin.from("deposit_categories").upsert(
      {
        id: categoryId,
        label: getEmailRequestCategoryLabel(categoryId),
        price: categoryId === "bebas" ? 1000 : 1500,
        is_active: true,
      },
      { onConflict: "id", ignoreDuplicates: true }
    );

    // Automatically close any existing active request for the same category
    const { error: closeErr } = await supabaseAdmin
      .from("email_requests")
      .update({ status: "closed", updated_at: nowIso })
      .eq("category_id", categoryId)
      .eq("status", "active");

    if (closeErr) {
      if (isMissingEmailRequestsTableError(closeErr)) {
        return NextResponse.json(
          {
            success: false,
            error: "Tabel email_requests belum tersedia di database. Jalankan migrasi 20261201_email_requests.sql terlebih dahulu.",
          },
          { status: 503 }
        );
      }
      throw closeErr;
    }

    const { data: created, error: insertErr } = await supabaseAdmin
      .from("email_requests")
      .insert({
        category_id: categoryId,
        quantity,
        fulfilled_count: 0,
        price_per_account: pricePerAccount,
        status: "active",
        note: cleanNote,
        created_by: auth.user?.id || null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select(
        "id, category_id, quantity, fulfilled_count, price_per_account, status, note, created_by, created_at, updated_at"
      )
      .single();

    if (insertErr || !created) {
      throw insertErr || new Error("Insert email_requests returned empty");
    }

    await logAuditEvent({
      event: "CMS_CONFIG_UPDATE",
      severity: "INFO",
      actorId: auth.user?.id || null,
      actorEmail: auth.user?.email || null,
      targetId: String(created.id),
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "EMAIL_REQUEST_CREATED",
        category_id: categoryId,
        quantity,
        price_per_account: pricePerAccount,
      },
    });

    return NextResponse.json(
      { success: true, request: created },
      { status: 201, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[ADMIN_EMAIL_REQUESTS_POST_ERR]", err);
    return NextResponse.json(
      { success: false, error: "Gagal membuat request email baru." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Payload update tidak valid." },
        { status: 400 }
      );
    }

    const record = body as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error: "ID request email tidak valid." },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("email_requests")
      .select("id, category_id, quantity, fulfilled_count, price_per_account, status, note")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingEmailRequestsTableError(fetchErr)) {
        return NextResponse.json(
          { success: false, error: "Tabel email_requests belum tersedia di database." },
          { status: 503 }
        );
      }
      throw fetchErr;
    }

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Request email tidak ditemukan." },
        { status: 404 }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (record.action === "close" || record.status === "closed") {
      updates.status = "closed";
    } else {
      if (record.quantity !== undefined) {
        const qty = Math.floor(Number(record.quantity));
        if (!Number.isFinite(qty) || qty < 1 || qty > 100_000) {
          return NextResponse.json(
            { success: false, error: "Target jumlah akun harus antara 1 hingga 100.000." },
            { status: 400 }
          );
        }
        updates.quantity = qty;
        if (existing.status === "active" && Number(existing.fulfilled_count || 0) >= qty) {
          updates.status = "fulfilled";
        }
      }
      if (record.price_per_account !== undefined) {
        const price = Math.floor(Number(record.price_per_account));
        if (!Number.isFinite(price) || price < 500 || price > 100_000) {
          return NextResponse.json(
            { success: false, error: "Harga khusus per akun harus antara Rp 500 hingga Rp 100.000." },
            { status: 400 }
          );
        }
        updates.price_per_account = price;
      }
      if (record.note !== undefined) {
        updates.note =
          typeof record.note === "string" && record.note.trim()
            ? sanitizeInputText(record.note.trim(), 200)
            : null;
      }
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("email_requests")
      .update(updates)
      .eq("id", id)
      .select(
        "id, category_id, quantity, fulfilled_count, price_per_account, status, note, created_by, created_at, updated_at"
      )
      .single();

    if (updErr || !updated) {
      throw updErr || new Error("Update email_requests returned empty");
    }

    await logAuditEvent({
      event: "CMS_CONFIG_UPDATE",
      severity: "INFO",
      actorId: auth.user?.id || null,
      actorEmail: auth.user?.email || null,
      targetId: id,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: updates.status === "closed" ? "EMAIL_REQUEST_CLOSED" : "EMAIL_REQUEST_UPDATED",
        updates,
      },
    });

    return NextResponse.json(
      { success: true, request: updated },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[ADMIN_EMAIL_REQUESTS_PATCH_ERR]", err);
    return NextResponse.json(
      { success: false, error: "Gagal memperbarui request email." },
      { status: 500 }
    );
  }
}
