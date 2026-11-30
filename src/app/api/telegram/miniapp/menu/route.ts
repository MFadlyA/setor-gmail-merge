import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, RATE_LIMITS } from "@/lib/security/rate-limiter";
import { fetchAllRows, readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { requireActiveUserById } from "@/lib/auth-helpers";
import { verifyTelegramWebAppInitData } from "@/lib/telegram-bot/auth";
import { isAcceptedDepositStatus, isDepositPendingQueue, isDepositProblematic } from "@/lib/mock-data";

export async function POST(req: NextRequest) {
  if (!checkRateLimit(req, RATE_LIMITS.API, "tg_miniapp_menu").success)
    return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { status: 429 });
  const body = await req.json().catch(() => null);
  const { valid, identity } = verifyTelegramWebAppInitData(body?.initData, readServerEnv("TELEGRAM_BOT_TOKEN") || "");
  if (!valid || !identity) return NextResponse.json({ error: "Buka kembali menu dari bot Telegram." }, { status: 401 });
  try {
    const { data: profile, error } = await supabaseAdmin.from("profiles").select("id, name")
      .eq("telegram_chat_id", identity.id).maybeSingle();
    if (error) throw error;
    if (!profile) return NextResponse.json({ error: "Hubungkan akun lewat /start untuk melihat ringkasan." }, { status: 403 });
    const activeCheck = await requireActiveUserById(profile.id);
    if (!activeCheck.active) return activeCheck.response;
    const [wallet, deposits] = await Promise.all([
      supabaseAdmin.from("wallets").select("balance").eq("user_id", profile.id).maybeSingle(),
      fetchAllRows((from, to) => supabaseAdmin.from("deposits").select("status, check_status").eq("user_id", profile.id)
        .order("id").range(from, to)),
    ]);
    if (wallet.error || deposits.error) throw wallet.error || deposits.error;
    return NextResponse.json({
      name: profile.name || identity.firstName, balance: Number(wallet.data?.balance ?? 0),
      pending: deposits.data.filter(d => isDepositPendingQueue(d.status, d.check_status)).length,
      issues: deposits.data.filter(d => isDepositProblematic(d.status, d.check_status)).length,
      accepted: deposits.data.filter(d => isAcceptedDepositStatus(d.status)).length,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Ringkasan akun gagal dimuat. Coba lagi." }, { status: 503 });
  }
}
