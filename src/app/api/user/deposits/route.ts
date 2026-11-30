import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimit as checkIpRateLimit, getClientIp } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { sanitizeInputText, sanitizeErrorMessage } from "@/lib/security";
import { processUserDepositSubmission } from "@/lib/deposits/create-deposit";
import { logUserActivity } from "@/lib/security/activity-logger";

export const dynamic = "force-dynamic";

function extractBearerOrCookieToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return (
    req.cookies.get("sb-access-token")?.value ||
    req.cookies.get("sb-auth-token")?.value ||
    null
  );
}

export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, insertedCount: 0, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const ipRate = checkIpRateLimit(req, { maxRequests: 10, windowMs: 60_000 }, "user_deposit_ip");
  if (!ipRate.success) {
    return NextResponse.json(
      {
        success: false,
        insertedCount: 0,
        error: "Terlalu banyak permintaan setor dalam waktu singkat. Mohon tunggu sebentar.",
      },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  try {
    const token = extractBearerOrCookieToken(req);
    if (!token) {
      return NextResponse.json(
        { success: false, insertedCount: 0, error: "Akses ditolak: Sesi login tidak ditemukan." },
        { status: 401 }
      );
    }

    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json(
        { success: false, insertedCount: 0, error: "Akses ditolak: Sesi login tidak sah atau kedaluwarsa." },
        { status: 401 }
      );
    }

    const user = authData.user;
    if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) {
      return NextResponse.json(
        { success: false, insertedCount: 0, error: "Akun Anda sedang diblokir oleh Administrator." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);

    const res = await processUserDepositSubmission({
      userId: user.id,
      userEmail: user.email,
      userFullName: user.user_metadata?.full_name || user.user_metadata?.name || null,
      bannedUntil: user.banned_until,
      body,
    });

    if (res.payload.success && (res.payload.insertedCount || 0) > 0) {
      const gmails = Array.isArray(body?.accounts)
        ? body.accounts
            .map((a: any) => (typeof a?.gmail === "string" ? a.gmail.trim().toLowerCase() : null))
            .filter((g: string | null): g is string => Boolean(g))
            .slice(0, 10)
        : typeof body?.gmail === "string"
          ? [body.gmail.trim().toLowerCase()]
          : [];
      const count = Number(res.payload.insertedCount) || 0;
      const pricePerAccount = Number(res.payload.pricePerAccount) || 0;
      await logUserActivity({
        event: "DEPOSIT_CREATED",
        actorId: user.id,
        actorEmail: user.email || null,
        targetId: res.payload.insertedIds?.[0] || null,
        targetType: "deposit",
        ip: getClientIp(req),
        country: req.headers.get("cf-ipcountry") || null,
        userAgent: req.headers.get("user-agent") || null,
        details: {
          deposit_ids: res.payload.insertedIds || [],
          count,
          category: res.payload.categoryId || null,
          amount: pricePerAccount * count,
          price_per_account: pricePerAccount,
          gmails,
        },
      });
    }

    return NextResponse.json(res.payload, {
      status: res.status,
      ...(res.retryAfter ? { headers: { "Retry-After": res.retryAfter } } : {}),
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, insertedCount: 0, error: sanitizeErrorMessage(err, "Gagal menyimpan data setoran.") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const ipRate = checkIpRateLimit(req, { maxRequests: 15, windowMs: 60_000 }, "user_deposit_contact_ip");
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak permintaan. Mohon tunggu sebentar." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  try {
    const token = extractBearerOrCookieToken(req);
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak ditemukan." },
        { status: 401 }
      );
    }

    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak sah." },
        { status: 401 }
      );
    }

    const user = authData.user;
    if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) {
      return NextResponse.json(
        { success: false, error: "Akun Anda sedang diblokir oleh Administrator." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const rawContact = typeof body?.contact_info === "string" ? body.contact_info.trim() : "";
    const cleanContact = sanitizeInputText(rawContact, 100);

    if (!cleanContact || cleanContact.length < 3) {
      return NextResponse.json(
        { success: false, error: "Masukkan username Telegram atau nomor WhatsApp yang valid." },
        { status: 400 }
      );
    }

    const rawIds: string[] = Array.isArray(body?.depositIds)
      ? body.depositIds
          .filter((id: unknown) => typeof id === "string" && id.trim().length > 0)
          .slice(0, 15)
      : [];

    let targetRows: Array<{ id: string; note?: string | null }> = [];
    if (rawIds.length > 0) {
      const { data } = await supabaseAdmin
        .from("deposits")
        .select("id, note")
        .eq("user_id", user.id)
        .in("id", rawIds);
      targetRows = data || [];
    } else {
      const { data } = await supabaseAdmin
        .from("deposits")
        .select("id, note")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10);
      targetRows = data || [];
    }

    if (targetRows.length === 0) {
      return NextResponse.json({ success: true, updatedCount: 0 });
    }

    const targetIds = targetRows.map((r) => r.id);
    const nowStr = new Date().toISOString();

    const { error: updErr } = await supabaseAdmin
      .from("deposits")
      .update({ contact_info: cleanContact, updated_at: nowStr })
      .eq("user_id", user.id)
      .in("id", targetIds);

    if (updErr && /contact_info/i.test(updErr.message || "")) {
      await Promise.all(
        targetRows.map((row) => {
          const baseNote = String(row.note || "")
            .replace(/\|?\s*Kontak:\s*[^|]+/gi, "")
            .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
            .trim();
          const mergedNote = baseNote ? `${baseNote} | Kontak: ${cleanContact}` : `Kontak: ${cleanContact}`;
          return supabaseAdmin
            .from("deposits")
            .update({ note: mergedNote, updated_at: nowStr })
            .eq("user_id", user.id)
            .eq("id", row.id);
        })
      );
    } else if (updErr) {
      return NextResponse.json(
        { success: false, error: sanitizeErrorMessage(updErr, "Gagal menyimpan kontak.") },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, updatedCount: targetIds.length });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorMessage(err, "Gagal menyimpan kontak.") },
      { status: 500 }
    );
  }
}
