import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { readServerEnv } from "@/lib/supabase/admin";
import { handleTelegramUpdate } from "@/lib/telegram-bot/commands";

export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

export async function POST(req: NextRequest) {
  const expected = readServerEnv("TELEGRAM_WEBHOOK_SECRET");
  const provided = req.headers.get("x-telegram-bot-api-secret-token") || "";

  if (!expected || !provided || !safeEqual(provided, expected)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let update: unknown = null;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  try {
    await handleTelegramUpdate(update);
  } catch (err) {
    console.error(
      "[TG_BOT_UPDATE_ERROR]",
      err instanceof Error ? err.message : String(err)
    );
  }

  // Always return 200 after passing secret check so 5xx alerts never trigger on Telegram retries
  return NextResponse.json({ ok: true });
}
