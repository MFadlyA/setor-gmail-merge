import { readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimitByKey } from "@/lib/security/rate-limiter";
import {
  isAcceptedDepositStatus,
  isIssueDepositStatus,
  isPendingDepositStatus,
  isRejectedDepositStatus,
} from "@/lib/mock-data";
import { getAdminChatId, isAdminChat, sendAdminMessage, sendBotMessage } from "./api";
import {
  buildAdminAntreanText,
  buildAdminPendingWdText,
  buildAdminSaldoText,
  buildDaySummary,
  buildPendingDepositsText,
} from "./admin";
import { answerFreeText, buildFaqText } from "./faq";
import {
  depositIssueHint,
  depositStatusLabel,
  escapeHtml,
  formatRupiah,
  formatWib,
  maskPhone,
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
      `/riwayat — 5 setoran/penarikan terakhir`,
      `/wd — info &amp; status penarikan saldo`,
      `/lapor &lt;pesan&gt; — kirim laporan ke Admin`,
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
      `/wd — lihat WD menunggu persetujuan admin`,
      `/antrean — hitungan antrean &amp; status hari ini`,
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

function sanitizeReportBody(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .slice(0, 1500);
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
        const hint = depositIssueHint(d.status);
        const ts = formatWib(d.updated_at || d.created_at);
        const hintSuffix = hint ? ` — <i>${escapeHtml(hint)}</i>` : "";
        return `• <code>${escapeHtml(d.gmail)}</code> — <b>${label}</b>${hintSuffix} (${ts})`;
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

    if (cmd === "/riwayat") {
      if (!profile) {
        await sendBotMessage(
          chatId,
          `🔒 Akun website kamu belum terhubung.\nHubungkan akun dulu: ketik /start lalu masukkan kodenya di ${SITE_BASE_URL}/profil.`
        );
        return;
      }

      const [depRes, wdRes] = await Promise.all([
        supabaseAdmin
          .from("deposits")
          .select("gmail, amount, status, created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(5),
        supabaseAdmin
          .from("withdrawals")
          .select("id, amount, account_number, status, created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

      type HistoryItem = { ts: number; line: string };
      const combined: HistoryItem[] = [];

      for (const d of depRes.error ? [] : depRes.data || []) {
        const ts = Date.parse(String(d.created_at || "")) || 0;
        const label = depositStatusLabel(d.status);
        combined.push({
          ts,
          line: `📥 Setor <code>${escapeHtml(d.gmail)}</code> • ${formatRupiah(
            Number(d.amount) || 0
          )} — <b>${label}</b> (${formatWib(d.created_at)})`,
        });
      }

      for (const w of wdRes.error ? [] : wdRes.data || []) {
        const ts = Date.parse(String(w.created_at || "")) || 0;
        combined.push({
          ts,
          line: `💸 WD DANA ${escapeHtml(maskPhone(w.account_number))} • ${formatRupiah(
            Number(w.amount) || 0
          )} — <b>${wdStatusShort(w.status)}</b> (${formatWib(w.created_at)})`,
        });
      }

      combined.sort((a, b) => b.ts - a.ts);
      const top5 = combined.slice(0, 5);

      if (top5.length === 0) {
        await sendBotMessage(
          chatId,
          `📭 Belum ada riwayat setoran maupun penarikan untuk akun <b>${escapeHtml(profile.name)}</b>.`
        );
        return;
      }

      await sendBotMessage(
        chatId,
        [
          `🕘 <b>5 Riwayat Terakhir (${escapeHtml(profile.name)})</b>`,
          ...top5.map((it) => `• ${it.line}`),
          ``,
          `Detail lengkap: ${SITE_BASE_URL}/riwayat`,
        ].join("\n")
      );
      return;
    }

    if (cmd === "/lapor") {
      if (!profile) {
        await sendBotMessage(
          chatId,
          `🔒 Akun website kamu belum terhubung.\nHubungkan akun dulu: ketik /start lalu masukkan kodenya di ${SITE_BASE_URL}/profil.`
        );
        return;
      }

      const rawArg = text.replace(/^\/lapor(?:@[a-z0-9_]+)?\s*/i, "");
      const messageBody = sanitizeReportBody(rawArg);

      if (!messageBody || messageBody.length < 5) {
        await sendBotMessage(
          chatId,
          `📝 <b>Cara Kirim Laporan</b>\n` +
            `Ketik: <code>/lapor pesan kendala kamu</code>\n` +
            `Contoh: <code>/lapor WD saya #1a2b3c4d belum masuk sejak pagi</code>\n\n` +
            `Jika perlu melampirkan foto bukti, gunakan ${SITE_BASE_URL}/laporan.`
        );
        return;
      }

      const reportRate = checkRateLimitByKey(`tg_lapor:${profile.id}`, {
        maxRequests: 3,
        windowMs: 10 * 60_000,
      });
      if (!reportRate.success) {
        await sendBotMessage(
          chatId,
          `⏳ Batas pengiriman laporan tercapai. Silakan tunggu beberapa menit sebelum mengirim laporan baru.`
        );
        return;
      }

      const { data: profDetail } = await supabaseAdmin
        .from("profiles")
        .select("email")
        .eq("id", profile.id)
        .maybeSingle();

      const userEmail = profDetail?.email ? String(profDetail.email) : "-";
      const reportHtml = [
        `📋 <b>Laporan Baru via Bot Telegram</b>`,
        `👤 <b>Nama:</b> ${escapeHtml(profile.name)}`,
        `📧 <b>Email:</b> <code>${escapeHtml(userEmail)}</code>`,
        `🆔 <b>UID:</b> <code>${escapeHtml(profile.id)}</code>`,
        `⏰ <b>Waktu:</b> ${formatWib(new Date().toISOString())}`,
        ``,
        `📝 <b>Pesan:</b>`,
        escapeHtml(messageBody),
      ].join("\n");

      let delivered = false;
      if (getAdminChatId()) {
        delivered = await sendAdminMessage(reportHtml);
      } else {
        const fallbackReportChat = readServerEnv("TELEGRAM_CHAT_ID");
        if (fallbackReportChat) {
          delivered = await sendBotMessage(fallbackReportChat, reportHtml);
        }
      }

      if (delivered) {
        await sendBotMessage(
          chatId,
          `✅ <b>Laporan terkirim!</b>\nPesan kamu sudah diteruskan ke Admin. Jika perlu melampirkan foto/bukti, gunakan ${SITE_BASE_URL}/laporan.`
        );
      } else {
        await sendBotMessage(
          chatId,
          `⚠️ Layanan laporan bot sedang belum tersedia. Silakan kirim laporan melalui ${SITE_BASE_URL}/laporan.`
        );
      }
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

    if (cmd === "/wd") {
      if (admin) {
        const html = await buildAdminPendingWdText();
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

      const [{ config }, walletRes, wdRes] = await Promise.all([
        loadSiteConfigForBot(),
        supabaseAdmin
          .from("wallets")
          .select("balance, minimum_withdrawal")
          .eq("user_id", profile.id)
          .maybeSingle(),
        supabaseAdmin
          .from("withdrawals")
          .select("id, amount, net_amount, account_number, status, created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

      const balance = Number(walletRes.data?.balance) || 0;
      const cmsMin = Number(config.min_withdrawal);
      const effectiveMin =
        Number.isFinite(cmsMin) && cmsMin >= 1000
          ? Math.floor(cmsMin)
          : Math.max(1000, Number(walletRes.data?.minimum_withdrawal) || 5000);

      const wds = wdRes.error ? [] : wdRes.data || [];
      const wdLines =
        wds.length > 0
          ? wds.map(
              (w) =>
                `• #<code>${escapeHtml(String(w.id).slice(0, 8))}</code> • ${formatRupiah(
                  Number(w.amount) || 0
                )} → DANA ${escapeHtml(maskPhone(w.account_number))} — <b>${wdStatusShort(
                  w.status
                )}</b> (${formatWib(w.created_at)})`
            )
          : [`• Belum ada riwayat penarikan.`];

      await sendBotMessage(
        chatId,
        [
          `💸 <b>Status Penarikan Saldo (${escapeHtml(profile.name)})</b>`,
          `• Saldo tersedia: <b>${formatRupiah(balance)}</b>`,
          `• Minimal penarikan: <b>${formatRupiah(effectiveMin)}</b>`,
          ``,
          `<b>Penarikan Terakhir:</b>`,
          ...wdLines,
          ``,
          `Ajukan penarikan di ${SITE_BASE_URL}/profil.`,
        ].join("\n")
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

    if (cmd === "/antrean") {
      if (!admin) {
        await sendBotMessage(chatId, `⛔ Perintah ini tidak diizinkan.`);
        return;
      }
      const html = await buildAdminAntreanText();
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
