import { NextRequest, NextResponse } from "next/server";
import { readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { isKnownAdminEmail } from "@/lib/admin-whitelist";
import { checkRateLimitPersistent, getClientIp, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  findOrCreateTelegramSupabaseUser,
  issueSupabaseSessionForEmail,
  verifyTelegramLoginWidget,
} from "@/lib/telegram-bot/auth";
import { runInBackground, sendBotMessage } from "@/lib/telegram-bot/api";
import { escapeHtml } from "@/lib/telegram-bot/format";
import { setSessionCookies } from "@/lib/security/session-cookies";

export const dynamic = "force-dynamic";

const REPLAY_TTL_MS = 6 * 60_000;
const usedTelegramAuthHashes = new Map<string, number>();

async function claimTelegramAuthHashOnce(hash: string): Promise<boolean> {
  const cleanHash = hash.trim().toLowerCase();
  if (!cleanHash) return false;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + REPLAY_TTL_MS).toISOString();

  // Prune in-memory map
  if (usedTelegramAuthHashes.size > 1000) {
    for (const [k, exp] of usedTelegramAuthHashes.entries()) {
      if (exp <= nowMs) usedTelegramAuthHashes.delete(k);
    }
  }
  const existingMemExp = usedTelegramAuthHashes.get(cleanHash);
  if (existingMemExp && existingMemExp > nowMs) {
    return false;
  }

  // Cross-isolate atomic replay lock using `telegram_bot_sessions` primary key
  const replayKey = `tg_auth_hash:${cleanHash}`;
  try {
    await supabaseAdmin
      .from("telegram_bot_sessions")
      .delete()
      .like("chat_id", "tg_auth_hash:%")
      .lt("expires_at", nowIso);

    const { error } = await supabaseAdmin.from("telegram_bot_sessions").insert({
      chat_id: replayKey,
      state: { mode: "auth_replay" },
      expires_at: expiresAtIso,
      updated_at: nowIso,
    });

    if (error) {
      if (error.code === "23505") {
        usedTelegramAuthHashes.set(cleanHash, nowMs + REPLAY_TTL_MS);
        return false;
      }
      // If table unavailable, fall through to in-memory tracking below
    }
  } catch {
    // Fallback to in-memory tracking
  }

  usedTelegramAuthHashes.set(cleanHash, nowMs + REPLAY_TTL_MS);
  return true;
}

async function processTelegramAuth(
  req: NextRequest,
  rawFields: Record<string, unknown>,
  mode: "redirect" | "json"
) {
  const origin = req.nextUrl.origin;
  const clientIp = getClientIp(req);
  const country = req.headers.get("cf-ipcountry") || null;
  const userAgent = req.headers.get("user-agent") || null;

  const fail = (message: string, status: number) => {
    if (mode === "redirect") {
      return NextResponse.redirect(
        `${origin}/auth/callback?error=${encodeURIComponent(message)}`
      );
    }
    return NextResponse.json({ success: false, error: message }, { status });
  };

  const rate = await checkRateLimitPersistent(req, RATE_LIMITS.AUTH, "telegram_login");
  if (!rate.success) {
    return fail("Terlalu banyak percobaan login. Silakan tunggu sebentar.", 429);
  }

  const botToken = readServerEnv("TELEGRAM_BOT_TOKEN") || "";
  const verified = verifyTelegramLoginWidget(rawFields, botToken);

  if (!verified.valid || !verified.identity) {
    await logAuditEvent({
      event: "AUTH_FAILED",
      severity: "WARNING",
      ip: clientIp,
      country,
      userAgent,
      details: {
        provider: "telegram",
        reason: verified.error || "Invalid Telegram hash or auth_date",
      },
    });
    return fail(verified.error || "Autentikasi Telegram tidak valid.", 401);
  }

  // Prevent replay of captured Telegram Login Widget callback URLs within the 5-minute auth_date window
  const rawHash = typeof rawFields.hash === "string" ? rawFields.hash : "";
  const claimedHash = await claimTelegramAuthHashOnce(rawHash);
  if (!claimedHash) {
    await logAuditEvent({
      event: "AUTH_FAILED",
      severity: "WARNING",
      ip: clientIp,
      country,
      userAgent,
      details: {
        provider: "telegram",
        telegramId: verified.identity.id,
        reason: "Replayed Telegram login hash",
      },
    });
    return fail("Tautan autentikasi Telegram sudah digunakan. Silakan login ulang.", 401);
  }

  const provisioned = await findOrCreateTelegramSupabaseUser(verified.identity);
  if (!provisioned.ok || !provisioned.userId || !provisioned.email) {
    return fail(
      provisioned.error || "Gagal menyiapkan akun masuk Telegram.",
      provisioned.status || 500
    );
  }

  // Policy parity with `/api/auth/email`: administrator accounts MUST log in via Google OAuth only
  if (isKnownAdminEmail(provisioned.email)) {
    await logAuditEvent({
      event: "AUTH_FAILED",
      severity: "WARNING",
      actorId: provisioned.userId,
      actorEmail: provisioned.email,
      ip: clientIp,
      country,
      userAgent,
      details: {
        provider: "telegram",
        telegramId: verified.identity.id,
        reason: "Admin login via Telegram blocked (Google OAuth required)",
      },
    });
    return fail("Akun administrator wajib masuk melalui Google.", 403);
  }

  const session = await issueSupabaseSessionForEmail(provisioned.email);
  if (!session.ok || !session.accessToken || !session.refreshToken) {
    return fail(session.error || "Gagal menerbitkan sesi masuk.", 500);
  }

  await logAuditEvent({
    event: "AUTH_SUCCESS",
    severity: "INFO",
    actorId: provisioned.userId,
    actorEmail: provisioned.email,
    ip: clientIp,
    country,
    userAgent,
    details: {
      provider: "telegram",
      telegramId: verified.identity.id,
    },
  });

  await logUserActivity({
    event: "LOGIN_SUCCESS",
    actorId: provisioned.userId,
    actorEmail: provisioned.email,
    targetId: provisioned.userId,
    targetType: "user",
    ip: clientIp,
    country,
    userAgent,
    details: {
      provider: "telegram",
      telegram_chat_id: verified.identity.id,
    },
  });

  if (provisioned.wasNewlyLinked) {
    const safeName = escapeHtml(provisioned.name || verified.identity.firstName);
    const tgChatId = verified.identity.id;
    runInBackground(() =>
      sendBotMessage(
        tgChatId,
        `✅ <b>Akun berhasil terhubung otomatis!</b>\n` +
          `Halo <b>${safeName}</b>, akun website &amp; bot Telegram kamu sekarang sudah aktif.\n` +
          `Ketik /setor, /wd, atau /status kapan saja di bot ini.`
      )
    );
  }

  const isHttps = origin.startsWith("https://");
  const callbackUrl = "/auth/callback";

  if (mode === "redirect") {
    const redirectRes = NextResponse.redirect(`${origin}${callbackUrl}`);
    setSessionCookies(
      redirectRes,
      {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      },
      isHttps,
      req.headers.get("host") || req.nextUrl.hostname
    );
    return redirectRes;
  }

  const jsonRes = NextResponse.json(
    {
      success: true,
      redirectUrl: callbackUrl,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
  setSessionCookies(
    jsonRes,
    {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    },
    isHttps,
    req.headers.get("host") || req.nextUrl.hostname
  );
  return jsonRes;
}

export async function GET(req: NextRequest) {
  const fields: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    fields[key] = value;
  });

  const accept = req.headers.get("accept") || "";
  const isBrowserNav = accept.includes("text/html") || req.headers.get("sec-fetch-mode") === "navigate";
  return processTelegramAuth(req, fields, isBrowserNav ? "redirect" : "json");
}

export async function POST(req: NextRequest) {
  const csrf = validateCsrf(req);
  if (!csrf.valid) {
    return NextResponse.json(
      { success: false, error: "Validasi keamanan permintaan gagal." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "Payload autentikasi Telegram tidak valid." },
      { status: 400 }
    );
  }
  return processTelegramAuth(req, body as Record<string, unknown>, "json");
}
