import { MAX_INSTANT_WITHDRAWAL } from "@/lib/security";
import type { SiteConfig } from "@/lib/site-config";
import { AUTO_DISBURSE_MAX_AMOUNT } from "@/lib/dana/disbursement";
import { formatRupiah } from "./format";
import { SITE_BASE_URL } from "./public";

function faqPricing(cfg: SiteConfig): string {
  return (
    `💰 <b>Harga Setoran Gmail</b>\n` +
    `• Gmail Fresh: <b>${formatRupiah(cfg.price_per_gmail)}</b> / akun diterima\n` +
    `• Gmail Lama (Bebas): <b>${formatRupiah(cfg.price_bebas)}</b> / akun diterima`
  );
}

function faqSetor(): string {
  return (
    `📤 <b>Cara Setor Gmail</b>\n` +
    `Buka ${SITE_BASE_URL}/setor → pilih kategori → isi Gmail sesuai rules → kirim.\n` +
    `Status setoran berjalan dari <i>Dicek</i> ke <i>Diterima</i> atau <i>Ditolak</i>.`
  );
}

function faqWithdrawal(cfg: SiteConfig): string {
  const autoLimit = formatRupiah(AUTO_DISBURSE_MAX_AMOUNT);
  return (
    `💸 <b>Cara Tarik Saldo (DANA)</b>\n` +
    `Buka ${SITE_BASE_URL}/profil → tekan <b>Tarik Saldo</b> → masukkan nomor DANA → klik <b>Cek Akun DANA</b> → Ajukan.\n` +
    `• Penarikan ≤ <b>${autoLimit}</b> otomatis langsung cair.\n` +
    `• Penarikan &gt; <b>${autoLimit}</b> menunggu persetujuan admin.\n` +
    `• Minimal penarikan: <b>${formatRupiah(cfg.min_withdrawal)}</b>.`
  );
}

export function buildHargaText(cfg: SiteConfig): string {
  return [faqPricing(cfg), faqWithdrawal(cfg), `Maksimal ${formatRupiah(MAX_INSTANT_WITHDRAWAL)} per penarikan. Ketik /setor untuk mulai.`].join("\n\n");
}

function faqLinking(): string {
  return (
    `🔗 <b>Cara Hubungkan Akun</b>\n` +
    `Ketik /start di bot ini untuk mendapatkan kode 6 digit (berlaku 10 menit), lalu buka ${SITE_BASE_URL}/profil → kartu <b>Notifikasi Telegram</b> → masukkan kode tersebut.`
  );
}

export function buildFaqText(cfg: SiteConfig): string {
  return [
    `📚 <b>FAQ Setor Gmail</b>`,
    faqPricing(cfg),
    faqSetor(),
    faqWithdrawal(cfg),
    `🆘 <b>Bantuan / Laporan</b>\nKirim kendala lewat ${SITE_BASE_URL}/laporan.`,
  ].join("\n\n");
}

export function answerFreeText(text: string, cfg: SiteConfig): string {
  const q = text.toLowerCase();

  if (/harga|berapa|bayar|tarif|rate/.test(q)) {
    return faqPricing(cfg);
  }
  if (/wd|tarik|cair|penarikan|withdraw/.test(q)) {
    return faqWithdrawal(cfg);
  }
  if (/minimal|minimum|min\b/.test(q)) {
    return (
      `📌 Minimal penarikan saldo adalah <b>${formatRupiah(cfg.min_withdrawal)}</b>.\n\n` +
      faqWithdrawal(cfg)
    );
  }
  if (/setor|kirim\s*gmail|cara\s*daftar|jual/.test(q)) {
    return faqSetor();
  }
  if (/hubung|link|kode|connect/.test(q)) {
    return faqLinking();
  }

  return (
    buildFaqText(cfg) +
    `\n\n<b>Perintah yang tersedia:</b>\n` +
    `/setor • /wd • /status • /saldo • /riwayat • /lapor • /faq • /unlink`
  );
}
