export interface SiteConfig {
  // 1. Harga & Transaksi
  price_per_gmail: number;        // Default: 1500
  price_bebas: number;            // Default: 1000
  min_withdrawal: number;         // Default: 5000
  max_withdrawals_per_day: number;// Default: 3 (1 - 50x per hari)

  // Saklar On/Off Metode E-Wallet
  is_gopay_active: boolean;       // Default: true
  is_ovo_active: boolean;         // Default: true
  is_dana_active: boolean;        // Default: true
  is_shopeepay_active: boolean;   // Default: true

  // Saklar On/Off Pajak E-Wallet & Nominal Pajak
  tax_gopay_active: boolean;      // Default: true
  tax_gopay: number;              // Default: 1000
  tax_ovo_active: boolean;        // Default: true
  tax_ovo: number;                // Default: 1000
  tax_dana_active: boolean;       // Default: false
  tax_dana: number;               // Default: 0
  tax_shopeepay_active: boolean;  // Default: false
  tax_shopeepay: number;          // Default: 0

  // 2. Rules & Generator
  default_password: string;       // Wajib diatur di CMS (site_config.default_password)
  rule_status: string;            // Default: "Wajib Fresh (baru dibuat)"
  rule_nama: string;              // Default: "Wajib sama persis hasil generate"
  rule_usia: string;              // Default: "Lahir 18+ tahun"
  rule_keamanan: string;          // Default: "Tanpa No HP / Email Pemulihan"
  rules_detail_text: string[];    // Array 4 baris penjelasan detail aturan

  // 3. Landing Page & Pengumuman
  hero_headline_1: string;        // Default: "Ubah Akun"
  hero_headline_2: string;        // Default: "Gmail Jadi"
  hero_headline_3: string;        // Default: "Penghasilan"
  hero_subheadline: string;       // Default: "Buat akun Gmail dan dapatkan saldo. Pencairan instan via E-wallet dan Bank."
  platform_badge: string;         // Default: "Platform Setor Gmail Terpercaya 2026"
  badge_status_text: string;      // Default: "Platform sedang dalam tahap pengembangan"
  badge_status_active: boolean;   // Default: true
  landing_video_url: string;      // Default: "/cara-kerja.mp4"
  marquee_text: string;           // Default: "PROSES CEPAT • AMAN TERPERCAYA • PENCAIRAN INSTAN • SETOR SEKARANG •"

  // 4. Kontak & Komunitas
  whatsapp_channel_url: string;   // Default: "https://whatsapp.com/channel/0029VbEImqX7j6gFzKU9Qy1Y"
  telegram_admin_username: string;// Default: "winterhere"

  // 5. Fitur & Maintenance (Feature Flags)
  is_setor_active: boolean;       // Default: true
  is_checker_active: boolean;     // Default: true
  is_withdrawal_active: boolean;  // Default: true
  is_maintenance_mode: boolean;   // Default: false
  maintenance_message: string;    // Default: "Platform sedang dalam pemeliharaan berkala..."

  // 6. Retensi Kredensial (H-2)
  credential_retention_days_rejected: number; // Default: 30
  credential_retention_days_accepted: number; // Default: 180
  credential_purge_accepted_enabled: boolean; // Default: false (MATI)
}

export const DEFAULT_CONFIG: SiteConfig = {
  price_per_gmail: 1500,
  price_bebas: 1000,
  min_withdrawal: 5000,
  max_withdrawals_per_day: 3,

  is_gopay_active: false,
  is_ovo_active: false,
  is_dana_active: true,
  is_shopeepay_active: false,

  tax_gopay_active: true,
  tax_gopay: 1000,
  tax_ovo_active: true,
  tax_ovo: 1000,
  tax_dana_active: false,
  tax_dana: 0,
  tax_shopeepay_active: false,
  tax_shopeepay: 0,

  default_password: "",
  rule_status: "Wajib Fresh (baru dibuat)",
  rule_nama: "Wajib sama persis hasil generate",
  rule_usia: "Lahir 21+ tahun",
  rule_keamanan: "Tanpa No HP / Email Pemulihan",
  rules_detail_text: [
    "Wajib Fresh: Akun harus baru dibuat secara manual dan belum pernah didaftarkan ke platform/jasa lain.",
    "Nama Akun Sama Persis: Karakter, angka, dan huruf pada Gmail wajib 100% sama dengan hasil yang di-generate di situs ini. Dilarang mengubah atau menambah karakter apa pun.",
    "Usia 21+ Tahun: Atur tanggal dan tahun kelahiran akun Gmail di Google agar umur akun minimal 21 tahun (contoh: tahun 2000–2004).",
    "Tanpa Pemulihan: Akun dilarang menautkan nomor HP pemulihan atau email pemulihan agar peninjauan oleh admin lancar tanpa kendala OTP.",
  ],

  hero_headline_1: "Ubah Akun",
  hero_headline_2: "Gmail Jadi",
  hero_headline_3: "Penghasilan",
  hero_subheadline:
    "Setor Gmail dan dapatkan saldo\nPencairan instan via DANA",
  platform_badge: "Platform Setor Gmail Terpercaya 2026",
  badge_status_text: "Platform sedang dalam tahap pengembangan",
  badge_status_active: true,
  landing_video_url: "/cara-kerja.mp4",
  marquee_text:
    "PROSES CEPAT • AMAN TERPERCAYA • PENCAIRAN INSTAN • SETOR SEKARANG •",

  whatsapp_channel_url:
    "https://whatsapp.com/channel/0029VbEImqX7j6gFzKU9Qy1Y",
  telegram_admin_username: "winterhere",

  is_setor_active: true,
  is_checker_active: true,
  is_withdrawal_active: true,
  is_maintenance_mode: false,
  maintenance_message:
    "Platform sedang dalam pemeliharaan berkala untuk peningkatan sistem. Mohon kembali beberapa saat lagi.",

  credential_retention_days_rejected: 30,
  credential_retention_days_accepted: 180,
  credential_purge_accepted_enabled: false,
};

export interface CmsVersion {
  id: string;
  at: string;
  actor: string;
  changed: string[];
  config: SiteConfig;
}
