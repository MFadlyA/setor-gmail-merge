import { NextRequest, NextResponse } from "next/server";
import { readServerEnv } from "@/lib/supabase/admin";
import { isKnownAdminEmail } from "@/lib/admin-whitelist";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  findOrCreateTelegramSupabaseUser,
  issueSupabaseSessionForEmail,
  verifyTelegramLoginWidget,
} from "@/lib/telegram-bot/auth";
import { runInBackground, sendBotMessage } from "@/lib/telegram-bot/api";
import { escapeHtml } from "@/lib/telegram-bot/format";

export const dynamic = "force-dynamic";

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

  const rate = checkRateLimit(req, RATE_LIMITS.AUTH, "telegram_login");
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

  const provisioned = await findOrCreateTelegramSupabaseUser(verified.identity);
  if (!provisioned.ok || !provisioned.userId || !provisioned.email) {
    return fail(
      provisioned.error || "Gagal menyiapkan akun masuk Telegram.",
      provisioned.status || 500
    );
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

  const hashParams = new URLSearchParams({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
    token_type: "bearer",
  });
  const callbackUrl = `/auth/callback#${hashParams.toString()}`;

  if (mode === "redirect") {
    const res = NextResponse.redirect(`${origin}${callbackUrl}`);
    if (isKnownAdminEmail(provisioned.email)) {
      res.cookies.set("sb-access-token", session.accessToken, {
        httpOnly: true,
        secure: origin.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: 3600,
      });
    }
    return res;
  }

  const res = NextResponse.json({
    success: true,
    redirectUrl: callbackUrl,
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
  });

  if (isKnownAdminEmail(provisioned.email)) {
    res.cookies.set("sb-access-token", session.accessToken, {
      httpOnly: true,
      secure: origin.startsWith("https://"),
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
  }

  return res;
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
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "Payload autentikasi Telegram tidak valid." },
      { status: 400 }
    );
  }
  return processTelegramAuth(req, body as Record<string, unknown>, "json");
}
