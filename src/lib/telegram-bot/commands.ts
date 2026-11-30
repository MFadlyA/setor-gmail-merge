import { readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimitByKey } from "@/lib/security/rate-limiter";
import { logUserActivity } from "@/lib/security/activity-logger";
import {
  isValidStrictGmail,
  MAX_INSTANT_WITHDRAWAL,
  validateEWalletNumber,
  validateWithdrawalAmount,
} from "@/lib/security";
import { isDanaConfigured } from "@/lib/dana/client";
import { AUTO_DISBURSE_MAX_AMOUNT, inquireDanaAccount } from "@/lib/dana/disbursement";
import { executeUserWithdrawal } from "@/lib/dana/execute-withdrawal";
import {
  isAcceptedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  isRejectedDepositStatus,
} from "@/lib/mock-data";
import {
  answerCallbackQuery,
  deleteBotMessage,
  editBotMessage,
  getAdminChatId,
  type InlineKeyboardMarkup,
  tgApi,
  isAdminChat,
  sendAdminMessage,
  sendBotMessage,
  sendBotMessageWithMarkup,
} from "./api";
import {
  buildAdminAntreanText,
  buildAdminPendingWdInteractive,
  buildAdminSaldoText,
  buildDaySummary,
  buildPendingDepositsInteractive,
} from "./admin";
import {
  adminBotProcessWithdrawal,
  adminBotUpdateDepositStatus,
  buildDepositConfirmationPrompt,
  buildWdConfirmationPrompt,
  renderSingleDepositCard,
  renderSingleWdCard,
} from "./admin-actions";
import { buildOnDemandAnomalyReport } from "./anomalies";
import { answerFreeText, buildFaqText, buildHargaText } from "./faq";
import {
  categoryLabel,
  depositIssueHint,
  depositStatusLabel,
  escapeHtml,
  formatRupiah,
  formatWib,
  maskPhone,
  wibDayRange,
} from "./format";
import { findProfileByChatId, issueLinkCode, type LinkedTelegramProfile, unlinkChat } from "./link";
import { SITE_BASE_URL, TELEGRAM_BOT_USERNAME } from "./public";
import { clearChatSession, getChatSession, setChatSession } from "./sessions";
import { loadSiteConfigForBot } from "./site-config";

interface TelegramUpdateShape {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: { id?: number | string; type?: string };
    text?: string;
  };
  callback_query?: {
    id?: string;
    data?: string;
    message?: {
      message_id?: number;
      chat?: { id?: number | string; type?: string };
    };
  };
}

function buildMenuLines(isLinked: boolean, isAdmin: boolean): string {
  const lines: string[] = [];
  if (isLinked) {
    lines.push(
      `<b>Perintah Akun:</b>`,
      `/setor — setor akun Gmail via Mini App aman`,
      `/wd — tarik saldo ke DANA`,
      `/status — ringkasan setoran &amp; saldo`,
      `/saldo — saldo &amp; minimal penarikan`,
      `/riwayat — 5 setoran/penarikan terakhir`,
      `/lapor &lt;pesan&gt; — kirim laporan ke Admin`,
      `/harga — harga setoran &amp; cara penarikan`,
      `/faq — tanya jawab &amp; rules`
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
      `/setoran — antrean pending + tombol Terima/Tolak`,
      `/wd — WD menunggu ACC + tombol ACC/Tolak`,
      `/antrean — hitungan antrean &amp; status hari ini`,
      `/saldo — saldo MDA &amp; statistik WD hari ini`,
      `/hariini — ringkasan hari ini &amp; scan`,
      `/anomali — cek anomali &amp; keamanan saat ini`
    );
  }

  return lines.join("\n");
}

function wdStatusShort(status?: string | null): string {
  const st = String(status || "").toLowerCase();
  if (st === "success") return "Berhasil";
  if (st === "rejected" || st === "failed") return "Ditolak";
  return "Diproses";
}

function sanitizeReportBody(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .slice(0, 1500);
}

function miniAppSetorMarkup(url = `${SITE_BASE_URL}/telegram/setor`): InlineKeyboardMarkup {
  return {
    inline_keyboard: [[{ text: "🔐 Buka Mini App Setor Aman", web_app: { url } }]],
  };
}

/**
 * Detects if a user accidentally pasted a password, credential combo (`email@gmail.com:pass`),
 * or 2FA secret directly in the Telegram chat so the bot can immediately delete the message.
 */
function looksLikePastedPasswordOrSecret(rawText: string, inSetorEmailMode: boolean): boolean {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Combo patterns: `user@gmail.com:password`, `user@gmail.com|password`, `user@gmail.com password`
    if (/^[a-z0-9._%+-]+@gmail\.com\s*[:|;]\s*\S+/i.test(line)) {
      return true;
    }
    const wsParts = line.split(/\s+/);
    if (
      wsParts.length >= 2 &&
      /^[a-z0-9._%+-]+@gmail\.com$/i.test(wsParts[0]) &&
      !wsParts[1].toLowerCase().endsWith("@gmail.com")
    ) {
      return true;
    }
    // Explicit labeled password/secret
    if (/^(?:password|pass|pw|kata\s*sandi|sandi|2fa|totp|secret)\s*[:=]\s*\S+/i.test(line)) {
      return true;
    }
  }

  // In setor_email wizard, pasting a raw password/2FA token without `@`
  if (inSetorEmailMode && lines.length === 1 && !lines[0].includes("@")) {
    const single = lines[0];
    if (!/^(?:batal|cancel)$/i.test(single) && single.length >= 6 && !/\s/.test(single)) {
      return true;
    }
  }

  return false;
}

function oneTapWebLoginMarkup(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [{ text: "📋 Buka Menu Utama", web_app: { url: `${SITE_BASE_URL}/telegram/menu` } }],
      [
        {
          text: "🚀 Masuk Otomatis ke Website (1 Klik)",
          login_url: {
            url: `${SITE_BASE_URL}/api/auth/telegram`,
            request_write_access: true,
          },
        },
      ],
    ],
  };
}

async function promptUnlinkedAccount(chatId: string): Promise<void> {
  await sendBotMessageWithMarkup(
    chatId,
    `🔒 <b>Akun kamu belum terhubung.</b>\n` +
      `• Tekan tombol <b>Masuk Otomatis ke Website</b> di bawah untuk langsung masuk &amp; terhubung dalam 1 klik (tanpa kode), atau\n` +
      `• Ketik /start jika ingin menghubungkan akun Email/Google yang sudah ada.`,
    oneTapWebLoginMarkup()
  );
}

async function checkLinkedUserBanStatus(
  userId: string
): Promise<{ allowed: boolean; bannedUntil: string | null; reason?: string }> {
  try {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (error || !data?.user) {
      return {
        allowed: false,
        bannedUntil: null,
        reason: "Status akun tidak dapat diverifikasi saat ini. Silakan coba lagi nanti.",
      };
    }
    const bannedUntil = data.user.banned_until ?? null;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      return {
        allowed: false,
        bannedUntil,
        reason: "Akun Anda sedang diblokir oleh Administrator.",
      };
    }
    return { allowed: true, bannedUntil };
  } catch {
    return {
      allowed: false,
      bannedUntil: null,
      reason: "Status akun tidak dapat diverifikasi saat ini. Silakan coba lagi nanti.",
    };
  }
}

async function startSetorFlow(chatId: string, profile: LinkedTelegramProfile): Promise<void> {
  const banCheck = await checkLinkedUserBanStatus(profile.id);
  if (!banCheck.allowed) {
    await clearChatSession(chatId);
    await sendBotMessage(chatId, `⛔ ${escapeHtml(banCheck.reason || "Akses ditolak.")}`);
    return;
  }

  const { config } = await loadSiteConfigForBot();
  if (config.is_maintenance_mode) {
    await sendBotMessage(
      chatId,
      `⚠️ ${escapeHtml(config.maintenance_message || "Platform sedang dalam pemeliharaan sistem.")}`
    );
    return;
  }
  if (config.is_setor_active === false) {
    await sendBotMessage(chatId, `⚠️ Layanan Setor Gmail sedang dinonaktifkan sementara oleh Admin.`);
    return;
  }

  await clearChatSession(chatId);
  const markup: InlineKeyboardMarkup = {
    inline_keyboard: [
      [
        {
          text: `📧 Gmail Fresh (${formatRupiah(config.price_per_gmail)})`,
          callback_data: "u:setor:cat:good",
        },
        {
          text: `📨 Gmail Lama (${formatRupiah(config.price_bebas)})`,
          callback_data: "u:setor:cat:bebas",
        },
      ],
      [{ text: "🔐 Buka Form Mini App Langsung", web_app: { url: `${SITE_BASE_URL}/telegram/setor` } }],
    ],
  };

  await sendBotMessageWithMarkup(
    chatId,
    `📤 <b>Setor Akun Gmail</b>\n` +
      `Pilih kategori setoran di bawah untuk validasi email dulu, atau buka Mini App secara langsung.\n\n` +
      `<i>Catatan keamanan: jangan pernah mengirim password di chat. Password &amp; 2FA hanya diisi lewat Mini App.</i>`,
    markup
  );
}

async function handleSetorEmailsInput(
  chatId: string,
  profile: LinkedTelegramProfile,
  categoryId: "good" | "bebas",
  rawText: string
): Promise<void> {
  if (/^(?:batal|cancel)$/i.test(rawText.trim())) {
    await clearChatSession(chatId);
    await sendBotMessage(chatId, `✅ Sesi setor dibatalkan.`);
    return;
  }

  const banCheck = await checkLinkedUserBanStatus(profile.id);
  if (!banCheck.allowed) {
    await clearChatSession(chatId);
    await sendBotMessage(chatId, `⛔ ${escapeHtml(banCheck.reason || "Akses ditolak.")}`);
    return;
  }

  const tokens = rawText
    .split(/[\s,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    await sendBotMessage(chatId, `Kirim minimal 1 alamat <code>@gmail.com</code> (atau ketik <b>batal</b>).`);
    return;
  }

  if (tokens.length > 10) {
    await sendBotMessage(chatId, `❌ Maksimal 10 alamat Gmail per pengiriman setoran.`);
    return;
  }

  const invalid = tokens.filter((t) => !isValidStrictGmail(t));
  if (invalid.length > 0) {
    await sendBotMessage(
      chatId,
      `❌ Format Gmail tidak valid: <code>${escapeHtml(invalid[0])}</code>.\nPastikan hanya mengirim alamat <code>@gmail.com</code> yang benar (tanpa password).`
    );
    return;
  }

  const seenNorm = new Set<string>();
  const uniquePairs: Array<{ raw: string; norm: string }> = [];
  for (const em of tokens) {
    const atIdx = em.lastIndexOf("@");
    const norm = atIdx !== -1 ? `${em.slice(0, atIdx).replace(/\./g, "")}@gmail.com` : em;
    if (!seenNorm.has(norm)) {
      seenNorm.add(norm);
      uniquePairs.push({ raw: em, norm });
    }
  }

  const { data: existingRows } = await supabaseAdmin
    .from("deposits")
    .select("normalized_gmail")
    .in(
      "normalized_gmail",
      uniquePairs.map((p) => p.norm)
    );

  const existingSet = new Set(
    (existingRows || []).map((r) => String(r.normalized_gmail || "").toLowerCase())
  );

  const availableEmails = uniquePairs
    .filter((p) => !existingSet.has(p.norm))
    .map((p) => p.raw);

  if (availableEmails.length === 0) {
    await sendBotMessage(
      chatId,
      `⚠️ Alamat Gmail tersebut sudah pernah disetorkan sebelumnya. Silakan kirim alamat Gmail lain atau ketik <b>batal</b>.`
    );
    return;
  }

  await clearChatSession(chatId);
  const miniAppUrl = `${SITE_BASE_URL}/telegram/setor?cat=${categoryId}&emails=${encodeURIComponent(
    availableEmails.join(",")
  )}`;

  await sendBotMessageWithMarkup(
    chatId,
    `✅ <b>${availableEmails.length} Gmail siap disetor</b> (${escapeHtml(
      categoryLabel(categoryId)
    )}).\n` +
      availableEmails.map((e) => `• <code>${escapeHtml(e)}</code>`).join("\n") +
      `\n\nTekan tombol di bawah untuk mengisi <b>Password &amp; Secret 2FA</b> dengan aman di Mini App:`,
    miniAppSetorMarkup(miniAppUrl)
  );
}

async function startUserWdFlow(chatId: string, profile: LinkedTelegramProfile): Promise<void> {
  const banCheck = await checkLinkedUserBanStatus(profile.id);
  if (!banCheck.allowed) {
    await clearChatSession(chatId);
    await sendBotMessage(chatId, `⛔ ${escapeHtml(banCheck.reason || "Akses ditolak.")}`);
    return;
  }

  const [{ config }, walletRes, profRes] = await Promise.all([
    loadSiteConfigForBot(),
    supabaseAdmin
      .from("wallets")
      .select("balance, minimum_withdrawal")
      .eq("user_id", profile.id)
      .maybeSingle(),
    supabaseAdmin
      .from("profiles")
      .select("dana_number")
      .eq("id", profile.id)
      .maybeSingle(),
  ]);

  if (config.is_maintenance_mode) {
    await sendBotMessage(
      chatId,
      `⚠️ ${escapeHtml(config.maintenance_message || "Platform sedang dalam pemeliharaan sistem.")}`
    );
    return;
  }

  if (config.is_withdrawal_active === false || config.is_dana_active === false) {
    await sendBotMessage(
      chatId,
      `⚠️ Layanan penarikan saldo DANA sedang dinonaktifkan sementara oleh Admin.`
    );
    return;
  }

  const balance = Number(walletRes.data?.balance) || 0;
  const cmsMin = Number(config.min_withdrawal);
  const effectiveMin =
    Number.isFinite(cmsMin) && cmsMin >= 1000
      ? Math.floor(cmsMin)
      : Math.max(1000, Number(walletRes.data?.minimum_withdrawal) || 5000);

  if (balance < effectiveMin) {
    await clearChatSession(chatId);
    await sendBotMessage(
      chatId,
      `❌ <b>Saldo belum mencukupi untuk penarikan.</b>\n` +
        `• Saldo tersedia: <b>${formatRupiah(balance)}</b>\n` +
        `• Minimal penarikan: <b>${formatRupiah(effectiveMin)}</b>`
    );
    return;
  }

  const rawDana = typeof profRes.data?.dana_number === "string" ? profRes.data.dana_number.trim() : "";
  const validSaved = rawDana ? validateEWalletNumber(rawDana) : { valid: false, cleaned: "" };
  const savedPhone = validSaved.valid ? validSaved.cleaned : undefined;

  await setChatSession(chatId, { mode: "wd_phone", savedPhone });

  const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
  if (savedPhone) {
    rows.push([
      {
        text: `📱 Pakai DANA ${maskPhone(savedPhone)}`,
        callback_data: "u:wd:saved",
      },
    ]);
  }
  rows.push([{ text: "✖️ Batal", callback_data: "u:cancel" }]);

  await sendBotMessageWithMarkup(
    chatId,
    `💸 <b>Tarik Saldo ke DANA</b>\n` +
      `• Saldo tersedia: <b>${formatRupiah(balance)}</b>\n` +
      `• Minimal penarikan: <b>${formatRupiah(effectiveMin)}</b>\n\n` +
      (savedPhone
        ? `Pilih nomor DANA tersimpan di bawah, atau ketik nomor DANA tujuan baru (diawali <code>08</code>):`
        : `Ketik nomor DANA tujuan kamu (diawali <code>08</code>, 10–13 digit):`),
    { inline_keyboard: rows }
  );
}

async function promptWdAmountStep(
  chatId: string,
  profile: LinkedTelegramProfile,
  cleanedPhone: string,
  editMessageId?: number
): Promise<void> {
  const [{ config }, walletRes] = await Promise.all([
    loadSiteConfigForBot(),
    supabaseAdmin
      .from("wallets")
      .select("balance, minimum_withdrawal")
      .eq("user_id", profile.id)
      .maybeSingle(),
  ]);

  const balance = Number(walletRes.data?.balance) || 0;
  const cmsMin = Number(config.min_withdrawal);
  const effectiveMin =
    Number.isFinite(cmsMin) && cmsMin >= 1000
      ? Math.floor(cmsMin)
      : Math.max(1000, Number(walletRes.data?.minimum_withdrawal) || 5000);

  if (balance < effectiveMin) {
    await clearChatSession(chatId);
    const lowMsg =
      `❌ <b>Saldo tidak mencukupi.</b>\n` +
      `Saldo tersedia: <b>${formatRupiah(balance)}</b> (minimal ${formatRupiah(effectiveMin)}).`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, lowMsg);
    else await sendBotMessage(chatId, lowMsg);
    return;
  }

  await setChatSession(chatId, { mode: "wd_amount", phone: cleanedPhone });

  const quickButtons: InlineKeyboardMarkup["inline_keyboard"] = [];
  const row1: InlineKeyboardMarkup["inline_keyboard"][number] = [];
  if (balance >= 10_000 && effectiveMin <= 10_000 && balance !== 10_000) {
    row1.push({ text: "Rp10.000", callback_data: "u:wd:amt:10000" });
  }
  const maxQuick = Math.min(balance, MAX_INSTANT_WITHDRAWAL);
  row1.push({
    text: `Tarik Semua (${formatRupiah(maxQuick)})`,
    callback_data: `u:wd:amt:${maxQuick}`,
  });
  quickButtons.push(row1);
  quickButtons.push([{ text: "✖️ Batal", callback_data: "u:cancel" }]);

  const html =
    `💸 <b>Nomor Tujuan:</b> DANA <code>${escapeHtml(maskPhone(cleanedPhone))}</code>\n` +
    `• Saldo tersedia: <b>${formatRupiah(balance)}</b>\n` +
    `• Minimal penarikan: <b>${formatRupiah(effectiveMin)}</b>\n\n` +
    `Ketik nominal penarikan dalam angka (contoh: <code>10000</code>), atau pilih cepat di bawah:`;

  if (editMessageId) {
    await editBotMessage(chatId, editMessageId, html, { inline_keyboard: quickButtons });
  } else {
    await sendBotMessageWithMarkup(chatId, html, { inline_keyboard: quickButtons });
  }
}

async function prepareWdConfirmationStep(
  chatId: string,
  profile: LinkedTelegramProfile,
  phone: string,
  rawAmountInput: string | number,
  editMessageId?: number
): Promise<void> {
  const banCheck = await checkLinkedUserBanStatus(profile.id);
  if (!banCheck.allowed) {
    await clearChatSession(chatId);
    const msg = `⛔ ${escapeHtml(banCheck.reason || "Akun Anda sedang diblokir oleh Administrator.")}`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  const numericStr = String(rawAmountInput).replace(/[^\d]/g, "");
  const parsedAmount = Number(numericStr);

  const [{ config }, walletRes] = await Promise.all([
    loadSiteConfigForBot(),
    supabaseAdmin
      .from("wallets")
      .select("balance, minimum_withdrawal")
      .eq("user_id", profile.id)
      .maybeSingle(),
  ]);

  const balance = Number(walletRes.data?.balance) || 0;
  const cmsMin = Number(config.min_withdrawal);
  const effectiveMin =
    Number.isFinite(cmsMin) && cmsMin >= 1000
      ? Math.floor(cmsMin)
      : Math.max(1000, Number(walletRes.data?.minimum_withdrawal) || 5000);

  const taxFee =
    config.tax_dana_active === false ? 0 : Math.max(0, Math.floor(Number(config.tax_dana) || 0));

  const val = validateWithdrawalAmount(parsedAmount, balance, effectiveMin);
  if (!val.valid) {
    const errHtml =
      `❌ <b>Nominal penarikan ditolak:</b> ${escapeHtml(val.error || "Nominal tidak valid.")}\n` +
      `Saldo tersedia: <b>${formatRupiah(balance)}</b> | Minimal: <b>${formatRupiah(effectiveMin)}</b>.`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, errHtml);
    else await sendBotMessage(chatId, errHtml);
    return;
  }

  const amount = val.cleanAmount;
  if (amount > MAX_INSTANT_WITHDRAWAL) {
    const msg = `❌ Batas maksimal penarikan per transaksi adalah ${formatRupiah(MAX_INSTANT_WITHDRAWAL)}.`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  if (amount <= taxFee) {
    const msg = `❌ Nominal penarikan harus lebih besar dari biaya admin (${formatRupiah(taxFee)}).`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  if (!isDanaConfigured()) {
    await clearChatSession(chatId);
    const msg = `⚠️ Integrasi pencairan DANA sedang belum aktif di server. Silakan coba lagi nanti.`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  const netAmount = Math.max(0, amount - taxFee);
  const inquiry = await inquireDanaAccount({
    phoneNumber: phone,
    amountIdr: netAmount,
  });

  if (!inquiry.ok) {
    await clearChatSession(chatId);
    const msg = `❌ <b>Cek Akun DANA Gagal:</b> ${escapeHtml(
      inquiry.friendlyError || "Nomor DANA tidak ditemukan atau tidak aktif."
    )}`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  if (inquiry.maxAmountIdr > 0 && netAmount > inquiry.maxAmountIdr) {
    await clearChatSession(chatId);
    const msg = `❌ Nominal melebihi sisa batas saldo akun DANA tujuan (maksimal ${formatRupiah(
      inquiry.maxAmountIdr
    )}).`;
    if (editMessageId) await editBotMessage(chatId, editMessageId, msg);
    else await sendBotMessage(chatId, msg);
    return;
  }

  const customerName = inquiry.customerName || "Pengguna DANA";
  const nonce = crypto.randomUUID().replace(/-/g, "").slice(0, 10);

  await setChatSession(
    chatId,
    {
      mode: "wd_confirm",
      phone,
      amount,
      taxFee,
      netAmount,
      customerName,
      nonce,
    },
    5 * 60_000
  );

  const speedText =
    amount <= AUTO_DISBURSE_MAX_AMOUNT
      ? "⚡ Langsung cair otomatis"
      : "⏳ Menunggu persetujuan admin";
  const limitText =
    inquiry.maxAmountIdr > 0 ? formatRupiah(inquiry.maxAmountIdr) : "Tersedia";

  const confirmHtml = [
    `🛡️ <b>Konfirmasi Penarikan DANA</b>`,
    `• Nomor DANA: <code>${escapeHtml(maskPhone(phone))}</code>`,
    `• Nama Pemilik: <b>${escapeHtml(customerName)}</b>`,
    `• Sisa Limit Akun DANA: ${limitText}`,
    `• Jumlah Penarikan: <b>${formatRupiah(amount)}</b>`,
    `• Biaya Admin: <b>${taxFee > 0 ? `-${formatRupiah(taxFee)}` : "Rp0"}</b>`,
    `• Estimasi Diterima: <b>${formatRupiah(netAmount)}</b>`,
    `• Proses: ${speedText}`,
    ``,
    `Tekan tombol konfirmasi di bawah untuk melanjutkan:`,
  ].join("\n");

  const markup: InlineKeyboardMarkup = {
    inline_keyboard: [
      [
        {
          text: `✅ Konfirmasi Tarik ${formatRupiah(amount)}`,
          callback_data: `u:wd:ok:${nonce}`,
        },
      ],
      [{ text: "✖️ Batalkan", callback_data: "u:cancel" }],
    ],
  };

  if (editMessageId) {
    await editBotMessage(chatId, editMessageId, confirmHtml, markup);
  } else {
    await sendBotMessageWithMarkup(chatId, confirmHtml, markup);
  }
}

async function handleCallbackQuery(
  cb: NonNullable<TelegramUpdateShape["callback_query"]>
): Promise<void> {
  const cbId = cb.id || "";
  const data = typeof cb.data === "string" ? cb.data : "";
  const chat = cb.message?.chat;
  const messageId = cb.message?.message_id;

  if (!cbId || !chat || chat.id === undefined || chat.type !== "private") {
    if (cbId) await answerCallbackQuery(cbId);
    return;
  }

  const chatId = String(chat.id);
  const rl = checkRateLimitByKey(`tg_cb:${chatId}`, {
    maxRequests: 25,
    windowMs: 60_000,
  });
  if (!rl.success) {
    await answerCallbackQuery(cbId, "Terlalu cepat, tunggu sebentar.");
    return;
  }

  // Admin interactive two-tap actions (`a:*`) — strictly gated to private admin chat
  if (data.startsWith("a:")) {
    if (!isAdminChat(chatId, chat.type)) {
      // Silently ignore callback queries from non-admin chats (Spec Bagian 1 #1)
      await answerCallbackQuery(cbId);
      return;
    }

    if (data === "a:d0:list") {
      await answerCallbackQuery(cbId, "Aksi dibatalkan");
      const view = await buildPendingDepositsInteractive();
      if (messageId) await editBotMessage(chatId, messageId, view.html, view.markup);
      else await sendBotMessageWithMarkup(chatId, view.html, view.markup);
      return;
    }

    if (data.startsWith("a:ds0:")) {
      const depId = data.slice("a:ds0:".length);
      await answerCallbackQuery(cbId, "Aksi dibatalkan");
      const card = await renderSingleDepositCard(depId);
      if (card && messageId) {
        await editBotMessage(chatId, messageId, card.html, card.markup);
      }
      return;
    }

    if (data === "a:w0:list") {
      await answerCallbackQuery(cbId, "Aksi dibatalkan");
      const view = await buildAdminPendingWdInteractive();
      if (messageId) await editBotMessage(chatId, messageId, view.html, view.markup);
      else await sendBotMessageWithMarkup(chatId, view.html, view.markup);
      return;
    }

    if (data.startsWith("a:ws0:")) {
      const wdId = data.slice("a:ws0:".length);
      await answerCallbackQuery(cbId, "Aksi dibatalkan");
      const card = await renderSingleWdCard(wdId);
      if (card && messageId) {
        await editBotMessage(chatId, messageId, card.html, card.markup);
      }
      return;
    }

    if (data.startsWith("a:d1:") || data.startsWith("a:ds1:")) {
      const isSingle = data.startsWith("a:ds1:");
      const rest = data.slice(isSingle ? "a:ds1:".length : "a:d1:".length);
      const actCode = rest.slice(0, 1);
      const depId = rest.slice(2);
      const action = actCode === "a" ? "accept" : "reject";
      await answerCallbackQuery(cbId, "Konfirmasi diperlukan");
      const prompt = await buildDepositConfirmationPrompt(
        depId,
        action,
        isSingle ? "single" : "list"
      );
      if (messageId) await editBotMessage(chatId, messageId, prompt.html, prompt.markup);
      else await sendBotMessageWithMarkup(chatId, prompt.html, prompt.markup);
      return;
    }

    if (data.startsWith("a:d2:")) {
      const rest = data.slice("a:d2:".length);
      const actCode = rest.slice(0, 1);
      const depId = rest.slice(2);
      const action = actCode === "a" ? "accept" : "reject";
      await answerCallbackQuery(cbId, "Memproses setoran...");
      const res = await adminBotUpdateDepositStatus({
        depositId: depId,
        action,
        adminChatId: chatId,
      });
      const nextMarkup: InlineKeyboardMarkup = {
        inline_keyboard: [[{ text: "🔄 Kembali ke Antrean /setoran", callback_data: "a:d0:list" }]],
      };
      if (messageId) await editBotMessage(chatId, messageId, res.html, nextMarkup);
      else await sendBotMessageWithMarkup(chatId, res.html, nextMarkup);
      return;
    }

    if (data.startsWith("a:w1:") || data.startsWith("a:ws1:")) {
      const isSingle = data.startsWith("a:ws1:");
      const rest = data.slice(isSingle ? "a:ws1:".length : "a:w1:".length);
      const actCode = rest.slice(0, 1);
      const wdId = rest.slice(2);
      const action = actCode === "a" ? "approve" : "reject";
      await answerCallbackQuery(cbId, "Konfirmasi diperlukan");
      const prompt = await buildWdConfirmationPrompt(
        wdId,
        action,
        isSingle ? "single" : "list"
      );
      if (messageId) await editBotMessage(chatId, messageId, prompt.html, prompt.markup);
      else await sendBotMessageWithMarkup(chatId, prompt.html, prompt.markup);
      return;
    }

    if (data.startsWith("a:w2:")) {
      const rest = data.slice("a:w2:".length);
      const actCode = rest.slice(0, 1);
      const wdId = rest.slice(2);
      const action = actCode === "a" ? "approve" : "reject";
      await answerCallbackQuery(cbId, "Memproses penarikan...");
      if (messageId) {
        await editBotMessage(chatId, messageId, `⏳ Memproses aksi admin untuk WD #<code>${escapeHtml(wdId.slice(0, 8))}</code>...`);
      }
      const res = await adminBotProcessWithdrawal({
        withdrawalId: wdId,
        action,
        adminChatId: chatId,
      });
      const nextMarkup: InlineKeyboardMarkup = {
        inline_keyboard: [[{ text: "🔄 Kembali ke Antrean /wd", callback_data: "a:w0:list" }]],
      };
      if (messageId) await editBotMessage(chatId, messageId, res.html, nextMarkup);
      else await sendBotMessageWithMarkup(chatId, res.html, nextMarkup);
      return;
    }

    await answerCallbackQuery(cbId);
    return;
  }

  if (data === "u:cancel") {
    await clearChatSession(chatId);
    await answerCallbackQuery(cbId, "Dibatalkan");
    if (messageId) {
      await editBotMessage(chatId, messageId, `✖️ Aksi dibatalkan.`);
    }
    return;
  }

  const profile = await findProfileByChatId(chatId);
  if (!profile) {
    await answerCallbackQuery(cbId, "Hubungkan akun terlebih dahulu.", true);
    return;
  }

  if (data === "u:setor:cat:good" || data === "u:setor:cat:bebas") {
    const banCheck = await checkLinkedUserBanStatus(profile.id);
    if (!banCheck.allowed) {
      await clearChatSession(chatId);
      await answerCallbackQuery(cbId, banCheck.reason || "Akses ditolak.", true);
      return;
    }

    const categoryId: "good" | "bebas" = data.endsWith(":bebas") ? "bebas" : "good";
    await setChatSession(chatId, { mode: "setor_email", categoryId });
    await answerCallbackQuery(cbId, categoryLabel(categoryId));

    const promptHtml =
      `📤 Kategori dipilih: <b>${escapeHtml(categoryLabel(categoryId))}</b>\n\n` +
      `Kirim alamat Gmail yang ingin disetor di chat ini (maksimal 10 alamat, pisahkan dengan baris baru).\n` +
      `⚠️ <b>Hanya kirim alamat Gmail — JANGAN kirim password di chat!</b>`;
    const cancelMarkup: InlineKeyboardMarkup = {
      inline_keyboard: [[{ text: "✖️ Batal", callback_data: "u:cancel" }]],
    };

    if (messageId) {
      await editBotMessage(chatId, messageId, promptHtml, cancelMarkup);
    } else {
      await sendBotMessageWithMarkup(chatId, promptHtml, cancelMarkup);
    }
    return;
  }

  if (data === "u:wd:saved") {
    const session = await getChatSession(chatId);
    if (!session || session.mode !== "wd_phone" || !session.savedPhone) {
      await answerCallbackQuery(cbId, "Sesi habis, ketik /wd lagi.", true);
      return;
    }
    await answerCallbackQuery(cbId);
    await promptWdAmountStep(chatId, profile, session.savedPhone, messageId);
    return;
  }

  if (data.startsWith("u:wd:amt:")) {
    const session = await getChatSession(chatId);
    if (!session || session.mode !== "wd_amount") {
      await answerCallbackQuery(cbId, "Sesi habis, ketik /wd lagi.", true);
      return;
    }
    const amtStr = data.slice("u:wd:amt:".length);
    await answerCallbackQuery(cbId, "Memeriksa akun DANA...");
    await prepareWdConfirmationStep(chatId, profile, session.phone, amtStr, messageId);
    return;
  }

  if (data.startsWith("u:wd:ok:")) {
    const nonce = data.slice("u:wd:ok:".length);
    const session = await getChatSession(chatId);
    if (!session || session.mode !== "wd_confirm" || session.nonce !== nonce) {
      await answerCallbackQuery(cbId, "Sesi konfirmasi sudah kedaluwarsa.", true);
      return;
    }

    const banCheck = await checkLinkedUserBanStatus(profile.id);
    if (!banCheck.allowed) {
      await clearChatSession(chatId);
      await answerCallbackQuery(cbId, banCheck.reason || "Akun Anda sedang diblokir.", true);
      if (messageId) {
        await editBotMessage(
          chatId,
          messageId,
          `⛔ ${escapeHtml(banCheck.reason || "Akun Anda sedang diblokir oleh Administrator.")}`
        );
      }
      return;
    }

    // Consume session BEFORE executing withdrawal to prevent double-click race
    await clearChatSession(chatId);
    await answerCallbackQuery(cbId, "Memproses penarikan...");

    if (messageId) {
      await editBotMessage(
        chatId,
        messageId,
        `⏳ Memproses penarikan <b>${formatRupiah(session.amount)}</b> ke DANA <code>${escapeHtml(
          maskPhone(session.phone)
        )}</code>...`
      );
    }

    const { data: profDetail } = await supabaseAdmin
      .from("profiles")
      .select("email, dana_number")
      .eq("id", profile.id)
      .maybeSingle();

    const execRes = await executeUserWithdrawal({
      userId: profile.id,
      userEmail: profDetail?.email ? String(profDetail.email) : null,
      bannedUntil: banCheck.bannedUntil,
      method: "DANA",
      accountNumber: session.phone,
      amount: session.amount,
      clientIp: "telegram-bot",
      userAgent: "TelegramBot",
    });

    if (execRes.payload.success) {
      // Save DANA number to profile if not yet saved
      if (!profDetail?.dana_number) {
        await supabaseAdmin
          .from("profiles")
          .update({ dana_number: session.phone, updated_at: new Date().toISOString() })
          .eq("id", profile.id);
      }

      const owner = escapeHtml(execRes.payload.customerName || session.customerName);
      const shortId = escapeHtml(String(execRes.payload.id || "").slice(0, 8));
      const doneHtml = execRes.payload.autoDisbursed
        ? `✅ <b>Saldo Berhasil Cair ke DANA!</b>\n` +
          `• Diterima: <b>${formatRupiah(
            Number(execRes.payload.netAmount) || session.netAmount
          )}</b>\n` +
          `• Tujuan: DANA <code>${escapeHtml(maskPhone(session.phone))}</code> a/n <b>${owner}</b>\n` +
          `• ID: #<code>${shortId}</code>`
        : `⏳ <b>Permintaan Penarikan Diproses</b>\n` +
          `• Jumlah: <b>${formatRupiah(session.amount)}</b> (net ${formatRupiah(
            Number(execRes.payload.netAmount) || session.netAmount
          )})\n` +
          `• Tujuan: DANA <code>${escapeHtml(maskPhone(session.phone))}</code> a/n <b>${owner}</b>\n` +
          `• ID: #<code>${shortId}</code>\n` +
          `Kamu akan menerima notifikasi begitu pencairan selesai.`;

      if (messageId) await editBotMessage(chatId, messageId, doneHtml);
      else await sendBotMessage(chatId, doneHtml);
    } else {
      const failHtml = `❌ <b>Penarikan Gagal</b>\n${escapeHtml(
        execRes.payload.error || "Gagal memproses penarikan saldo."
      )}`;
      if (messageId) await editBotMessage(chatId, messageId, failHtml);
      else await sendBotMessage(chatId, failHtml);
    }
    return;
  }

  await answerCallbackQuery(cbId);
}

export async function handleTelegramUpdate(rawUpdate: unknown): Promise<void> {
  if (!rawUpdate || typeof rawUpdate !== "object") return;
  const update = rawUpdate as TelegramUpdateShape;

  if (update.callback_query) {
    await handleCallbackQuery(update.callback_query);
    return;
  }

  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.id === undefined || msg.chat.type !== "private") {
    return;
  }

  if (typeof msg.text !== "string") return;
  const rawText = msg.text.trim();
  const menuAction = /^\/start(?:@[a-z0-9_]+)? menu_(wd|riwayat|lapor|faq)$/i.exec(rawText)?.[1]?.toLowerCase();
  const text = menuAction ? `/${menuAction}` : rawText;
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

  const activeSession = !isCommand ? await getChatSession(chatId) : null;

  // Global security rule: immediately delete any message where user pastes a password/secret in chat
  if (!isCommand && looksLikePastedPasswordOrSecret(text, activeSession?.mode === "setor_email")) {
    if (msg.message_id) {
      await deleteBotMessage(chatId, msg.message_id);
    }
    console.log(`[TG_BOT_UPDATE] update_id=${update.update_id ?? "-"} action=deleted_secret_paste`);
    await sendBotMessageWithMarkup(
      chatId,
      `🛡️ <b>Demi keamanan, pesan kamu baru saja dihapus dari chat!</b>\n` +
        `Jangan pernah mengirim password atau kode 2FA di ruang chat Telegram.\n` +
        `Gunakan tombol <b>Mini App</b> di bawah agar password dikirim terenkripsi langsung ke server.`,
      miniAppSetorMarkup()
    );
    return;
  }

  console.log(
    `[TG_BOT_UPDATE] update_id=${update.update_id ?? "-"} cmd=${cmd || activeSession?.mode || "text"}`
  );

  const admin = isAdminChat(chatId, chatType);
  const profile = await findProfileByChatId(chatId);

  if (isCommand) {
    if (cmd === "/batal" || cmd === "/cancel") {
      await clearChatSession(chatId);
      await sendBotMessage(chatId, `✅ Sesi aktif dibatalkan.`);
      return;
    }

    if (cmd === "/start" || cmd === "/help" || cmd === "/link" || cmd === "/login") {
      await clearChatSession(chatId);
      if (profile) {
        await sendBotMessageWithMarkup(
          chatId,
          `👋 Halo <b>${escapeHtml(profile.name)}</b>!\nAkun website kamu sudah terhubung dengan bot ini.\n\n` +
            buildMenuLines(true, admin),
          oneTapWebLoginMarkup()
        );
        return;
      }

      const [issued, { config }] = await Promise.all([issueLinkCode(chatId), loadSiteConfigForBot()]);
      const intro = [
        "👋 <b>Selamat datang di Setor Gmail!</b>",
        `Setoran yang diterima menambah saldo kamu: Fresh ${formatRupiah(config.price_per_gmail)} dan Bebas ${formatRupiah(config.price_bebas)} per akun. Saldo bisa ditarik ke DANA.`,
        "Saldo dan riwayat tersinkron antara website dan bot. Kamu juga bisa mendaftar di website dengan email, tanpa Telegram.",
        `Channel resmi kami hanya ${SITE_BASE_URL} dan @${TELEGRAM_BOT_USERNAME}. Gunakan keduanya untuk bertransaksi.`,
        "Tekan 🚀 Masuk Otomatis ke Website untuk masuk dengan Telegram.",
      ];
      if (issued) intro.push(`Sudah punya akun email/Google? Buka ${SITE_BASE_URL}/profil dan masukkan kode <code>${escapeHtml(issued.code)}</code> pada Notifikasi Telegram (berlaku 10 menit).`);
      if (admin) intro.push(buildMenuLines(false, true));
      await sendBotMessageWithMarkup(chatId, intro.join("\n\n"), oneTapWebLoginMarkup());
      return;
    }

    if (cmd === "/harga") {
      const { config } = await loadSiteConfigForBot();
      await sendBotMessage(chatId, buildHargaText(config));
      return;
    }

    if (cmd === "/setupmenu") {
      if (!admin) return;
      const commands = [
        ["start", "Mulai bot dan buka menu utama"], ["setor", "Setor akun Gmail"],
        ["saldo", "Cek saldo dan penarikan"], ["riwayat", "Riwayat setoran kamu"],
        ["status", "Status setoran dan penarikan terakhir"], ["wd", "Tarik saldo ke DANA"],
        ["harga", "Lihat harga dan cara penarikan"], ["lapor", "Lapor masalah"],
        ["faq", "Harga dan cara pakai"],
      ].map(([command, description]) => ({ command, description }));
      const [list, menu] = await Promise.all([
        tgApi("setMyCommands", { commands, scope: { type: "all_private_chats" } }),
        tgApi("setChatMenuButton", { menu_button: { type: "web_app", text: "Menu Utama", web_app: { url: SITE_BASE_URL + "/telegram/menu" } } }),
      ]);
      await sendBotMessage(chatId, `Daftar perintah: ${list.ok ? "terpasang" : "gagal"}. Tombol menu: ${menu.ok ? "terpasang" : "gagal"}.`);
      return;
    }

    if (cmd === "/setor") {
      if (!profile) {
        await promptUnlinkedAccount(chatId);
        return;
      }
      await startSetorFlow(chatId, profile);
      return;
    }

    if (cmd === "/status") {
      if (!profile) {
        await promptUnlinkedAccount(chatId);
        return;
      }

      const [depRes, walletRes, lastWdRes] = await Promise.all([
        supabaseAdmin
          .from("deposits")
          .select("gmail, status, check_status, updated_at, created_at")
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
        else if (isDepositPendingQueue(d.status, d.check_status)) pendingCount++;
        else if (isRejectedDepositStatus(d.status)) rejectedCount++;
        else if (isDepositProblematic(d.status, d.check_status)) issueCount++;
        else pendingCount++;
      }

      const recentLines = deposits.slice(0, 5).map((d) => {
        const label = depositStatusLabel(d.status, d.check_status);
        const hint = depositIssueHint(d.status, d.check_status);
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
        await promptUnlinkedAccount(chatId);
        return;
      }

      const [depRes, wdRes] = await Promise.all([
        supabaseAdmin
          .from("deposits")
          .select("gmail, amount, status, check_status, created_at")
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
        const label = depositStatusLabel(d.status, d.check_status);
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
        await promptUnlinkedAccount(chatId);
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
        await promptUnlinkedAccount(chatId);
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
          `Ketik /wd untuk tarik saldo ke DANA.`
      );
      return;
    }

    if (cmd === "/wd" || cmd === "/tarik") {
      if (cmd === "/wd" && admin && !menuAction) {
        const view = await buildAdminPendingWdInteractive();
        await sendBotMessageWithMarkup(chatId, view.html, view.markup);
        return;
      }

      if (!profile) {
        await promptUnlinkedAccount(chatId);
        return;
      }

      await startUserWdFlow(chatId, profile);
      return;
    }

    if (cmd === "/faq") {
      const { config } = await loadSiteConfigForBot();
      await sendBotMessage(chatId, buildFaqText(config));
      return;
    }

    if (cmd === "/unlink") {
      await clearChatSession(chatId);
      if (!profile) {
        await sendBotMessage(chatId, `Chat ini belum terhubung ke akun website mana pun.`);
        return;
      }

      const ok = await unlinkChat(chatId);
      if (ok) {
        await logUserActivity({
          event: "TELEGRAM_UNLINKED",
          actorId: profile.id,
          actorEmail: null,
          targetId: profile.id,
          targetType: "user",
          ip: "telegram-bot",
          details: { telegram_chat_id: String(chatId), source: "telegram_bot" },
        });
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
      const view = await buildPendingDepositsInteractive();
      await sendBotMessageWithMarkup(chatId, view.html, view.markup);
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

    if (cmd === "/anomali") {
      if (!admin) {
        await sendBotMessage(chatId, `⛔ Perintah ini tidak diizinkan.`);
        return;
      }
      const report = await buildOnDemandAnomalyReport();
      await sendBotMessageWithMarkup(chatId, report.html, report.markup);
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

  // Conversational wizard state handling for non-command text
  if (activeSession && profile) {
    if (activeSession.mode === "setor_email") {
      await handleSetorEmailsInput(chatId, profile, activeSession.categoryId, text);
      return;
    }

    if (activeSession.mode === "wd_phone") {
      if (/^(?:batal|cancel)$/i.test(text)) {
        await clearChatSession(chatId);
        await sendBotMessage(chatId, `✅ Penarikan dibatalkan.`);
        return;
      }
      const phoneCheck = validateEWalletNumber(text);
      if (!phoneCheck.valid) {
        await sendBotMessage(
          chatId,
          `❌ ${escapeHtml(
            phoneCheck.error || "Nomor DANA harus diawali 08 dan terdiri dari 10–13 digit."
          )}\nKetik ulang nomor DANA atau ketik <b>batal</b>.`
        );
        return;
      }
      await promptWdAmountStep(chatId, profile, phoneCheck.cleaned);
      return;
    }

    if (activeSession.mode === "wd_amount") {
      if (/^(?:batal|cancel)$/i.test(text)) {
        await clearChatSession(chatId);
        await sendBotMessage(chatId, `✅ Penarikan dibatalkan.`);
        return;
      }
      await prepareWdConfirmationStep(chatId, profile, activeSession.phone, text);
      return;
    }
  }

  const { config } = await loadSiteConfigForBot();
  await sendBotMessage(chatId, answerFreeText(text, config));
}
