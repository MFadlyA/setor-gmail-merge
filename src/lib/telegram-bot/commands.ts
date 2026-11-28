import { supabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimitByKey } from "@/lib/security/rate-limiter";
import {
  isAcceptedDepositStatus,
  isIssueDepositStatus,
  isPendingDepositStatus,
  isRejectedDepositStatus,
} from "@/lib/mock-data";
import { isAdminChat, sendBotMessage } from "./api";
import { buildAdminSaldoText, buildDaySummary, buildPendingDepositsText } from "./admin";
import { answerFreeText, buildFaqText } from "./faq";
import {
  depositStatusLabel,
  escapeHtml,
  formatRupiah,
  formatWib,
  wibDayRange,
} from "./format";
import { findProfileByChatId, issueLinkCode, unlinkChat } from "./link";
import { SITE_BASE_URL } from "./public";
import { loadSiteConfigForBot } from "./site-config";

interface TelegramUpdateShape {
  update_id?: number;
  message?: {
    chat?: { id?: number | string; type?: string };
    text?: string;
  };
}

function buildMenuLines(isLinked: boolean, isAdmin: boolean): string {
  const lines: string[] = [];
  if (isLinked) {
    lines.push(
      `<b>Perintah Akun:</b>`,
      `/status — ringkasan setoran &amp; saldo`,
      `/saldo — saldo &amp; minimal penarikan`,
      `/faq — tanya jawab &amp; rules`,
      `/unlink — putuskan akun website`
    );
  } else {
    lines.push(
      `<b>Perintah:</b>`,
      `/start — dapatkan kode hubungkan akun`,
      `/faq — info harga, cara setor &amp; tarik saldo`
    );
  }

  if (isAdmin) {
    lines.push(
      ``,
      `<b>Perintah Admin:</b>`,
      `/setoran — lihat antrean setoran pending`,
      `/saldo — saldo MDA &amp; statistik WD hari ini`,
      `/hariini — ringkasan hari ini`
    );
  }

  return lines.join("\n");
}

function wdStatusShort(status?: string | null): string {
  const st = String(status || "").toLowerCase();
  if (st === "berhasil") return "Berhasil";
  if (st === "ditolak") return "Ditolak";
  return "Diproses";
}

export async function handleTelegramUpdate(rawUpdate: unknown): Promise<void> {
  if (!rawUpdate || typeof rawUpdate !== "object") return;
  const update = rawUpdate as TelegramUpdateShape;
  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.id === undefined || msg.chat.type !== "private") {
    return;
  }

  if (typeof msg.text !== "string") return;
  const text = msg.text.trim();
  if (!text) return;

  const chatId = String(msg.chat.id);
  const chatType = msg.chat.type;

  const rl = checkRateLimitByKey(`tg_chat:${chatId}`, {
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rl.success) {
    return;
  }

  const isCommand = text.startsWith("/");
  let cmd = "";
  if (isCommand) {
    const firstToken = text.split(/\s+/)[0].toLowerCase();
    cmd = firstToken.replace(/@[a-z0-9_]+$/i, "");
  }

  console.log(
    `[TG_BOT_UPDATE] update_id=${update.update_id ?? "-"} cmd=${cmd || "text"}`
  );

  const admin = isAdminChat(chatId, chatType);
  const profile = await findProfileByChatId(chatId);

  if (isCommand) {
    if (cmd === "/start" || cmd === "/help" || cmd === "/link") {
      if (profile) {
        await sendBotMessage(
          chatId,
          `👋 Halo <b>${escapeHtml(profile.name)}</b>!\nAkun website kamu sudah terhubung dengan bot ini.\n\n` +
            buildMenuLines(true, admin)
        );
        return;
      }

      const issued = await issueLinkCode(chatId);
      const adminMenuPart = admin ? `\n\n${buildMenuLines(false, true)}` : "";

      if (!issued) {
        await sendBotMessage(
          chatId,
          `👋 Selamat datang di <b>Setor Gmail Bot</b>!\n\n` +
            `Fitur hubungkan akun sedang disiapkan, coba lagi nanti.${adminMenuPart}`
        );
        return;
      }

      await sendBotMessage(
        chatId,
        `👋 Selamat datang di <b>Setor Gmail Bot</b>!\n\n` +
          `Kode hubungkan akun kamu:\n` +
          `<code>${escapeHtml(issued.code)}</code> <i>(berlaku 10 menit)</i>\n\n` +
          `Buka ${SITE_BASE_URL}/profil → kartu <b>Notifikasi Telegram</b> → masukkan kode ini.\n\n` +
          `/faq — lihat informasi harga &amp; cara pakai${adminMenuPart}`
      );
      return;
    }

    if (cmd === "/status") {
      if (!profile) {
        await sendBotMessage(
          chatId,
          `🔒 Akun website kamu belum terhubung.\nHubungkan akun dulu: ketik /start lalu masukkan kodenya di ${SITE_BASE_URL}/profil.`
        );
        return;
      }

      const [depRes, walletRes, lastWdRes] = await Promise.all([
        supabaseAdmin
          .from("deposits")
          .select("gmail, status, updated_at, created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(5000),
        supabaseAdmin
          .from("wallets")
          .select("balance")
          .eq("user_id", profile.id)
          .maybeSingle(),
        supabaseAdmin
          .from("withdrawals")
          .select("amount, status, created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(1),
      ]);

      const deposits = depRes.error ? [] : depRes.data || [];
      let pendingCount = 0;
      let issueCount = 0;
      let acceptedCount = 0;
      let rejectedCount = 0;

      for (const d of deposits) {
        if (isAcceptedDepositStatus(d.status)) acceptedCount++;
        else if (isPendingDepositStatus(d.status)) pendingCount++;
        else if (isRejectedDepositStatus(d.status)) rejectedCount++;
        else if (isIssueDepositStatus(d.status)) issueCount++;
        else pendingCount++;
      }

      const recentLines = deposits.slice(0, 5).map((d) => {
        const label = depositStatusLabel(d.status);
        const ts = formatWib(d.updated_at || d.created_at);
        return `• <code>${escapeHtml(d.gmail)}</code> — ${label} (${ts})`;
      });

      const balance = Number(walletRes.data?.balance) || 0;
      const lastWd =
        !lastWdRes.error && lastWdRes.data && lastWdRes.data.length > 0 ? lastWdRes.data[0] : null;
      const wdText = lastWd
        ? `${formatRupiah(Number(lastWd.amount) || 0)} (${wdStatusShort(lastWd.status)}, ${formatWib(
            lastWd.created_at
          )})`
        : "Belum ada penarikan";

      const lines = [
        `📋 <b>Status Setoran (${escapeHtml(profile.name)})</b>`,
        `• Dicek: <b>${pendingCount}</b> | Butuh Tindakan: <b>${issueCount}</b>`,
        `• Diterima: <b>${acceptedCount}</b> | Ditolak: <b>${rejectedCount}</b>`,
        `• Saldo saat ini: <b>${formatRupiah(balance)}</b>`,
        `• WD terakhir: ${wdText}`,
      ];

      if (recentLines.length > 0) {
        lines.push(``, `<b>5 Setoran Terbaru:</b>`, ...recentLines);
      }

      await sendBotMessage(chatId, lines.join("\n"));
      return;
    }

    if (cmd === "/saldo") {
      if (admin) {
        const html = await buildAdminSaldoText();
        await sendBotMessage(chatId, html);
        return;
      }

      if (!profile) {
        await sendBotMessage(
          chatId,
          `🔒 Akun website kamu belum terhubung.\nHubungkan akun dulu: ketik /start lalu masukkan kodenya di ${SITE_BASE_URL}/profil.`
        );
        return;
      }

      const [{ config }, walletRes] = await Promise.all([
        loadSiteConfigForBot(),
        supabaseAdmin
          .from("wallets")
          .select("balance, total_earned, minimum_withdrawal")
          .eq("user_id", profile.id)
          .maybeSingle(),
      ]);

      const balance = Number(walletRes.data?.balance) || 0;
      const totalEarned = Number(walletRes.data?.total_earned) || 0;
      const cmsMin = Number(config.min_withdrawal);
      const effectiveMin =
        Number.isFinite(cmsMin) && cmsMin >= 1000
          ? Math.floor(cmsMin)
          : Math.max(1000, Number(walletRes.data?.minimum_withdrawal) || 5000);

      await sendBotMessage(
        chatId,
        `💳 <b>Saldo Akun (${escapeHtml(profile.name)})</b>\n` +
          `• Saldo tersedia: <b>${formatRupiah(balance)}</b>\n` +
          `• Total diterima: <b>${formatRupiah(totalEarned)}</b>\n` +
          `• Minimal penarikan: <b>${formatRupiah(effectiveMin)}</b>\n\n` +
          `Tarik saldo lewat ${SITE_BASE_URL}/profil.`
      );
      return;
    }

    if (cmd === "/faq") {
      const { config } = await loadSiteConfigForBot();
      await sendBotMessage(chatId, buildFaqText(config));
      return;
    }

    if (cmd === "/unlink") {
      if (!profile) {
        await sendBotMessage(chatId, `Chat ini belum terhubung ke akun website mana pun.`);
        return;
      }

      const ok = await unlinkChat(chatId);
      if (ok) {
        await sendBotMessage(
          chatId,
          `🔌 Akun diputus dari bot ini. Ketik /start kapan saja untuk menghubungkan lagi.`
        );
      } else {
        await sendBotMessage(chatId, `Gagal memutuskan akun. Silakan coba lagi sebentar.`);
      }
      return;
    }

    if (cmd === "/setoran") {
      if (!admin) {
        await sendBotMessage(chatId, `⛔ Perintah ini tidak diizinkan.`);
        return;
      }
      const html = await buildPendingDepositsText();
      await sendBotMessage(chatId, html);
      return;
    }

    if (cmd === "/hariini") {
      if (!admin) {
        await sendBotMessage(chatId, `⛔ Perintah ini tidak diizinkan.`);
        return;
      }
      const today = wibDayRange(0);
      const html = await buildDaySummary({
        startIso: today.startIso,
        endIso: new Date().toISOString(),
        label: `Ringkasan Hari Ini (${today.label})`,
      });
      await sendBotMessage(chatId, html);
      return;
    }

    await sendBotMessage(chatId, `Perintah tidak dikenal. Ketik /help.`);
    return;
  }

  const { config } = await loadSiteConfigForBot();
  await sendBotMessage(chatId, answerFreeText(text, config));
}
