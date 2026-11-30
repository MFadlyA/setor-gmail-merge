import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateCsrf } from "@/lib/security/csrf";
import { checkRateLimitPersistent, getClientIp } from "@/lib/security/rate-limiter";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { logUserActivity } from "@/lib/security/activity-logger";
import { sanitizeErrorMessage } from "@/lib/security";
import { runInBackground, sendBotMessage } from "@/lib/telegram-bot/api";
import { escapeHtml } from "@/lib/telegram-bot/format";
import { consumeLinkCode } from "@/lib/telegram-bot/link";
import { TELEGRAM_BOT_USERNAME } from "@/lib/telegram-bot/public";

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

async function authenticateUser(req: NextRequest) {
  const token = extractBearerOrCookieToken(req);
  if (!token) {
    return {
      user: null,
      response: NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak ditemukan." },
        { status: 401 }
      ),
    };
  }

  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return {
      user: null,
      response: NextResponse.json(
        { success: false, error: "Akses ditolak: Sesi login tidak sah atau kedaluwarsa." },
        { status: 401 }
      ),
    };
  }

  if (
    authData.user.banned_until &&
    new Date(authData.user.banned_until).getTime() > Date.now()
  ) {
    return {
      user: null,
      response: NextResponse.json(
        { success: false, error: "Akun Anda sedang diblokir oleh Administrator." },
        { status: 403 }
      ),
    };
  }

  return { user: authData.user, response: null };
}

export async function GET(req: NextRequest) {
  const auth = await authenticateUser(req);
  if (!auth.user) return auth.response!;

  try {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("telegram_chat_id, telegram_linked_at, notify_telegram")
      .eq("id", auth.user.id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: true, available: false });
    }

    return NextResponse.json({
      success: true,
      available: true,
      linked: Boolean(data?.telegram_chat_id),
      linkedAt: data?.telegram_linked_at || null,
      notifyTelegram: data?.notify_telegram !== false,
    });
  } catch {
    return NextResponse.json({ success: true, available: false });
  }
}

export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const rl = await checkRateLimitPersistent(
    req,
    { maxRequests: 10, windowMs: 10 * 60_000 },
    "tg_link_ip"
  );
  if (!rl.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak percobaan. Silakan coba beberapa saat lagi." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const auth = await authenticateUser(req);
  if (!auth.user) return auth.response!;

  const userRl = await checkRateLimitPersistent(
    auth.user.id,
    { maxRequests: 6, windowMs: 10 * 60_000 },
    "tg_link_uid"
  );
  if (!userRl.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak percobaan kode untuk akun ini. Tunggu beberapa menit." },
      { status: 429, headers: { "Retry-After": String(userRl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{6,10}$/.test(code)) {
      return NextResponse.json(
        { success: false, error: "Kode penghubung harus terdiri dari 8 karakter huruf/angka dari bot." },
        { status: 400 }
      );
    }

    const chatId = await consumeLinkCode(code);
    if (!chatId) {
      return NextResponse.json(
        {
          success: false,
          error:
            `Kode tidak valid atau sudah kedaluwarsa. Ketik /start di @${TELEGRAM_BOT_USERNAME} untuk kode baru.`,
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    // Ensure Telegram chat isn't bound to another account (unique constraint) and capture prior owner for audit
    const { data: detachedProfiles } = await supabaseAdmin
      .from("profiles")
      .update({
        telegram_chat_id: null,
        telegram_linked_at: null,
        updated_at: nowIso,
      })
      .eq("telegram_chat_id", chatId)
      .neq("id", auth.user.id)
      .select("id, email");

    const wasReassigned = Array.isArray(detachedProfiles) && detachedProfiles.length > 0;

    const { data: updatedProfile, error: updateErr } = await supabaseAdmin
      .from("profiles")
      .update({
        telegram_chat_id: chatId,
        telegram_linked_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", auth.user.id)
      .select("name")
      .maybeSingle();

    if (updateErr) {
      return NextResponse.json(
        {
          success: false,
          error: sanitizeErrorMessage(updateErr, "Gagal menghubungkan akun Telegram."),
        },
        { status: 500 }
      );
    }

    await logAuditEvent({
      event: "TELEGRAM_LINK_CHANGE",
      severity: wasReassigned ? "WARNING" : "INFO",
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      targetId: auth.user.id,
      ip: getClientIp(req),
      country: req.headers.get("cf-ipcountry") || null,
      details: {
        action: wasReassigned ? "LINK_REASSIGNED" : "LINK",
        previousOwnerIds: wasReassigned ? detachedProfiles.map((p) => p.id) : undefined,
      },
    });

    await logUserActivity({
      event: "TELEGRAM_LINKED",
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      targetId: auth.user.id,
      targetType: "user",
      ip: getClientIp(req),
      country: req.headers.get("cf-ipcountry") || null,
      userAgent: req.headers.get("user-agent") || null,
      details: { telegram_chat_id: chatId, reassigned: wasReassigned },
    });

    const displayName = escapeHtml(
      updatedProfile?.name || auth.user.email?.split("@")[0] || "Pengguna"
    );
    const reassignNotice = wasReassigned
      ? `\n⚠️ <i>Tautan pada akun website sebelumnya otomatis diputus.</i>`
      : "";
    runInBackground(() =>
      sendBotMessage(
        chatId,
        `✅ Akun website terhubung: <b>${displayName}</b>. Ketik /status untuk melihat setoranmu.${reassignNotice}`
      )
    );

    return NextResponse.json({
      success: true,
      linked: true,
      linkedAt: nowIso,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorMessage(err, "Gagal menghubungkan akun Telegram.") },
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

  const auth = await authenticateUser(req);
  if (!auth.user) return auth.response!;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.notifyTelegram !== "boolean") {
      return NextResponse.json(
        { success: false, error: "Nilai notifyTelegram tidak valid." },
        { status: 400 }
      );
    }

    const { error } = await supabaseAdmin
      .from("profiles")
      .update({
        notify_telegram: body.notifyTelegram,
        updated_at: new Date().toISOString(),
      })
      .eq("id", auth.user.id);

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: sanitizeErrorMessage(error, "Gagal memperbarui pengaturan notifikasi."),
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      notifyTelegram: body.notifyTelegram,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: sanitizeErrorMessage(err, "Gagal memperbarui pengaturan notifikasi."),
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Akses ditolak: Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const auth = await authenticateUser(req);
  if (!auth.user) return auth.response!;

  try {
    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("telegram_chat_id")
      .eq("id", auth.user.id)
      .maybeSingle();

    const oldChatId = existing?.telegram_chat_id ? String(existing.telegram_chat_id) : null;

    const { error } = await supabaseAdmin
      .from("profiles")
      .update({
        telegram_chat_id: null,
        telegram_linked_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", auth.user.id);

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: sanitizeErrorMessage(error, "Gagal memutuskan hubungan Telegram."),
        },
        { status: 500 }
      );
    }

    await logAuditEvent({
      event: "TELEGRAM_LINK_CHANGE",
      severity: "INFO",
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      targetId: auth.user.id,
      ip: getClientIp(req),
      country: req.headers.get("cf-ipcountry") || null,
      details: { action: "UNLINK" },
    });

    await logUserActivity({
      event: "TELEGRAM_UNLINKED",
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      targetId: auth.user.id,
      targetType: "user",
      ip: getClientIp(req),
      country: req.headers.get("cf-ipcountry") || null,
      userAgent: req.headers.get("user-agent") || null,
      details: { telegram_chat_id: oldChatId },
    });

    if (oldChatId) {
      runInBackground(() =>
        sendBotMessage(oldChatId, `🔌 Akun website diputus dari bot.`)
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: sanitizeErrorMessage(err, "Gagal memutuskan hubungan Telegram."),
      },
      { status: 500 }
    );
  }
}
