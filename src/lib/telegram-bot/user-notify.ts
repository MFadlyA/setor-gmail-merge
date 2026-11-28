import { supabaseAdmin } from "@/lib/supabase/admin";
import { runInBackground, sendBotMessage } from "./api";
import { escapeHtml, formatRupiah, maskPhone } from "./format";

async function notifyUser(userId: string, html: string): Promise<void> {
  try {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("telegram_chat_id, notify_telegram")
      .eq("id", userId)
      .maybeSingle();

    if (error || !data?.telegram_chat_id || data.notify_telegram === false) {
      return;
    }

    await sendBotMessage(String(data.telegram_chat_id), html);
  } catch (err) {
    console.warn("[TG_USER_NOTIFY_ERR]", err instanceof Error ? err.message : String(err));
  }
}

export function notifyUserDepositResult(params: {
  userId: string;
  gmail: string;
  outcome: "accepted" | "rejected";
  amount: number;
  reason?: string;
}): void {
  const safeGmail = escapeHtml(params.gmail);
  let html: string;

  if (params.outcome === "accepted") {
    html =
      `✅ <b>Setoran diterima</b>\n` +
      `+${formatRupiah(params.amount)} — Gmail <code>${safeGmail}</code> diterima. Saldo kamu sudah bertambah.`;
  } else {
    const cleanReason = escapeHtml(params.reason?.trim() || "Tidak memenuhi rules setoran.");
    html =
      `❌ <b>Setoran ditolak</b>\n` +
      `Gmail <code>${safeGmail}</code> ditolak.\n` +
      `Alasan: ${cleanReason}`;
  }

  runInBackground(() => notifyUser(params.userId, html));
}

export function notifyUserWithdrawalResult(params: {
  userId: string;
  withdrawalId: string;
  outcome: "success" | "rejected";
  amount: number;
  netAmount: number;
  accountNumber: string;
  reason?: string;
}): void {
  const masked = escapeHtml(maskPhone(params.accountNumber));
  const shortId = escapeHtml(params.withdrawalId.slice(0, 8));
  let html: string;

  if (params.outcome === "success") {
    html =
      `💸 <b>Penarikan berhasil</b>\n` +
      `${formatRupiah(params.netAmount)} sudah dikirim ke DANA ${masked}. (#${shortId})`;
  } else {
    const cleanReason = escapeHtml(params.reason?.trim() || "Pencairan tidak dapat diproses.");
    html =
      `↩️ <b>Penarikan ditolak</b>\n` +
      `Penarikan ${formatRupiah(params.amount)} ke DANA ${masked} ditolak.\n` +
      `Alasan: ${cleanReason}\n` +
      `Saldo ${formatRupiah(params.amount)} sudah dikembalikan ke akunmu.`;
  }

  runInBackground(() => notifyUser(params.userId, html));
}
