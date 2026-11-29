import { NextRequest, NextResponse } from "next/server";
import { readServerEnv } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limiter";
import { sanitizeErrorMessage } from "@/lib/security";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  findOrCreateTelegramSupabaseUser,
  verifyTelegramWebAppInitData,
} from "@/lib/telegram-bot/auth";
import { runInBackground, sendBotMessage } from "@/lib/telegram-bot/api";
import { categoryLabel, escapeHtml, formatRupiah } from "@/lib/telegram-bot/format";
import { processUserDepositSubmission } from "@/lib/deposits/create-deposit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ipRate = checkRateLimit(req, { maxRequests: 12, windowMs: 60_000 }, "tg_miniapp_setor");
  if (!ipRate.success) {
    return NextResponse.json(
      {
        success: false,
        insertedCount: 0,
        error: "Terlalu banyak permintaan setor. Mohon tunggu sebentar.",
      },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, insertedCount: 0, error: "Payload tidak valid." },
        { status: 400 }
      );
    }

    const initData = typeof body.initData === "string" ? body.initData : "";
    const botToken = readServerEnv("TELEGRAM_BOT_TOKEN") || "";

    const verified = verifyTelegramWebAppInitData(initData, botToken);
    if (!verified.valid || !verified.identity) {
      return NextResponse.json(
        {
          success: false,
          insertedCount: 0,
          error: verified.error || "Akses ditolak: initData Mini App Telegram tidak valid.",
        },
        { status: 401 }
      );
    }

    const provisioned = await findOrCreateTelegramSupabaseUser(verified.identity);
    if (!provisioned.ok || !provisioned.userId) {
      return NextResponse.json(
        {
          success: false,
          insertedCount: 0,
          error: provisioned.error || "Gagal memverifikasi akun pengguna Telegram.",
        },
        { status: provisioned.status || 500 }
      );
    }

    const result = await processUserDepositSubmission({
      userId: provisioned.userId,
      userEmail: provisioned.email,
      userFullName: provisioned.name,
      bannedUntil: provisioned.bannedUntil,
      body,
    });

    if (result.payload.success && result.payload.insertedCount > 0) {
      const catLabel = escapeHtml(categoryLabel(result.payload.categoryId));
      const priceText = formatRupiah(result.payload.pricePerAccount || 1500);
      const count = result.payload.insertedCount;
      const chatId = verified.identity.id;

      await logUserActivity({
        event: "MINIAPP_DEPOSIT_CREATED",
        actorId: provisioned.userId,
        actorEmail: provisioned.email || null,
        targetId: result.payload.insertedIds?.[0] || null,
        targetType: "deposit",
        ip: getClientIp(req),
        country: req.headers.get("cf-ipcountry") || null,
        userAgent: req.headers.get("user-agent") || null,
        details: {
          deposit_ids: result.payload.insertedIds || [],
          count,
          category: result.payload.categoryId || null,
          amount: (Number(result.payload.pricePerAccount) || 0) * count,
          source: "telegram_miniapp",
        },
      });

      runInBackground(() =>
        sendBotMessage(
          chatId,
          `📥 <b>Setoran berhasil dikirim via Mini App!</b>\n` +
            `• Jumlah akun: <b>${count}</b> (${catLabel})\n` +
            `• Estimasi harga: <b>${priceText}</b> / akun diterima\n` +
            `• Status awal: <b>Dicek</b>\n\n` +
            `Ketik /status kapan saja untuk memantau hasilnya.`
        )
      );
    }

    return NextResponse.json(result.payload, {
      status: result.status,
      ...(result.retryAfter ? { headers: { "Retry-After": result.retryAfter } } : {}),
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        insertedCount: 0,
        error: sanitizeErrorMessage(err, "Gagal mengirim setoran melalui Mini App."),
      },
      { status: 500 }
    );
  }
}
