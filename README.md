# 🚀 Setor Gmail Winter

[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat&logo=next.js)](https://nextjs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Database%20%26%20Auth-3ECF8E?style=flat&logo=supabase)](https://supabase.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-F38020?style=flat&logo=cloudflare)](https://pages.cloudflare.com/)
[![OWASP Secured](https://img.shields.io/badge/OWASP-Top%2010%20Compliant-shield?style=flat&color=brightgreen)](#-security--hardening)

**Setor Gmail Winter** adalah platform web modern untuk layanan setor akun Gmail secara aman, cepat, dan transparan. Dibangun dengan performa tinggi, optimasi caching global, proteksi anti-fraud, dan enkripsi tingkat tinggi berbasis standar OWASP Top 10.

---

## 🇲🇨 Bahasa Indonesia

### ✨ Fitur Utama
- **Autentikasi Aman:** Login praktis via Google OAuth & Supabase Auth.
- **Setor Gmail & Tracking Realtime:** Pemrosesan status setoran (Pending, Di Cek, Diterima, Ditolak) secara transparan.
- **Manajemen E-Wallet & Penarikan Saldo:** Pengelolaan akun DANA, OVO, GoPay, ShopeePay dengan validasi nomor otomatis.
- **Program Referral & Bonus:** Misi ajak teman dengan skema tracking bonus dan kode referral unik di halaman Profil.
- **Keamanan OWASP Top 10 & Anti-Fraud:** Proteksi transaksi atomic (Anti-Double Spending), rate-limiting penarikan saldo, verifikasi webhook signature, dan security headers.

### 🛠️ Tech Stack
- **Framework:** Next.js (App Router, React 19)
- **Database & Auth:** Supabase (PostgreSQL, Row Level Security, RPC Atomic Functions)
- **Deployment & Edge:** Cloudflare Pages & Cloudflare Workers
- **Styling & UI:** Tailwind CSS, Lucide Icons, Skeleton Loaders
- **Security & Validation:** Zod Schema Validation, OWASP Hardening, Custom Security Headers

---

## 🇬🇧 English

### ✨ Key Features
- **Secure Authentication:** Seamless login via Google OAuth & Supabase Auth.
- **Gmail Deposit & Realtime Tracking:** Transparent status tracking (Pending, Checking, Approved, Rejected).
- **E-Wallet & Withdrawal Management:** Manage DANA, OVO, GoPay, and ShopeePay accounts with automated validation.
- **Referral Program & Bonuses:** Invite friends mission with unique referral codes and bonus tracking built into the Profile section.
- **OWASP Top 10 Security & Anti-Fraud:** Atomic transaction processing (Anti-Double Spending), withdrawal rate-limiting, webhook signature verification, and HTTP security headers.

### 🛠️ Tech Stack
- **Framework:** Next.js (App Router, React 19)
- **Database & Auth:** Supabase (PostgreSQL, Row Level Security, RPC Atomic Functions)
- **Deployment & Edge:** Cloudflare Pages & Cloudflare Workers
- **Styling & UI:** Tailwind CSS, Lucide Icons, Skeleton Loaders
- **Security & Validation:** Zod Schema Validation, OWASP Hardening, Custom Security Headers

---

## 🛡️ Security & Hardening

Proyek ini telah melalui audit dan hardening keamanan komprehensif:
- **A01 & A07 (Access Control & Auth):** Verifikasi sesi pengguna server-side via `supabase.auth.getUser()` untuk mencegah IDOR.
- **A02 (Secrets Protection):** Enkripsi kunci rahasia dan pengisolasian `SUPABASE_SERVICE_ROLE_KEY` pada Server-Side saja.
- **A03 (Input Sanitization):** Sanitasi input teks dari XSS/Injeksi dan validasi tipe data ketat via Zod.
- **A04 (Anti-Double Spending):** Pemotongan saldo *atomic* di PostgreSQL database level untuk mencegah *race conditions*.
- **A10 & Fraud Protection:** Verifikasi token pada webhook payment gateway (Flip) & pembatasan frekuensi penarikan saldo (max 3x / 24 jam).

---

## 🚀 Getting Started (Development)

1. **Clone repository:**
   ```bash
   git clone https://github.com/komangabiw/setor-gmail-winter.git
   cd setor-gmail-winter
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Setup environment variables:**
   Buat file `.env.local` dan isi kredensial Supabase serta Telegram:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   TELEGRAM_BOT_TOKEN=your_telegram_bot_token
   TELEGRAM_CHAT_ID=your_telegram_chat_id
   ```

4. **Jalankan development server:**
   ```bash
   npm run dev
   ```

---

## 🧪 Staging Environment & Monitoring

Proyek ini memiliki konfigurasi Cloudflare Worker terpisah untuk **Staging** (`setor-gmail-merge-staging` di `wrangler.jsonc`) tanpa menyentuh konfigurasi Worker production (`setor-gmail-merge`):

- **URL Staging:** `https://setor-gmail-merge-staging.komangabiw.workers.dev`
- **Mode:** `DANA_ENV=sandbox`, cron trigger dinonaktifkan (`triggers.crons: []`) agar tidak menggandakan rekonsiliasi production.
- **Perintah Deploy Staging:**
  ```bash
  npm run deploy:staging
  ```
- **Setup Variables & Secrets Staging (Cloudflare Dashboard → `setor-gmail-merge-staging` → Settings → Variables and Secrets):**
  Salin kredensial Supabase, `ADMIN_EMAILS`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, dan kredensial `DANA_*` **sandbox** ke Worker staging, serta daftarkan URL callback staging di Supabase Auth Redirect URLs & Google OAuth Authorized Redirect URIs.
- **Error Monitoring (Sentry & Telegram 5xx Fallback):**
  - Tambahkan `SENTRY_DSN` (dan opsional `NEXT_PUBLIC_SENTRY_DSN`) pada Worker Secrets/Vars untuk mengaktifkan pelacakan error ke Sentry (jika belum diisi, integrasi Sentry otomatis nonaktif tanpa error).
  - Setiap respons `>= 500` pada endpoint `/api/*` atau uncaught Worker exception juga mengirim alert kritis ke Telegram (`TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID`).

---

## 🤖 Bot Telegram & Login Telegram (Tahap 1–5)

Bot `@WinterSetorGmail_bot` melayani user & admin dalam satu bot (sekaligus bot alert sistem):

- **Login dengan Telegram di Web (`/login`):** Tombol *Lanjutkan dengan Telegram* berdampingan dengan Google (`GET/POST /api/auth/telegram`, verifikasi HMAC-SHA256 + `auth_date` ≤ 24 jam, otomatis mengisi `profiles.telegram_chat_id`). Wajib daftarkan domain di BotFather: `/setdomain` → `www.setorgmail.com`.
- **Perintah User:** `/start`, `/setor` (validasi Gmail + buka Mini App `/telegram/setor` ber-`initData` untuk password & 2FA; pesan berisi password di chat otomatis dihapus), `/wd` (tarik ke DANA dengan inquiry + konfirmasi 2 ketukan), `/status`, `/saldo`, `/riwayat`, `/lapor <pesan>`, `/faq`, `/unlink`.
- **Perintah Admin (`TELEGRAM_ADMIN_CHAT_ID`):** `/setoran` (Terima/Tolak 2 ketukan + tulis `audit_logs`), `/wd` (ACC/Tolak WD 2 ketukan + tulis `audit_logs`), `/antrean`, `/saldo`, `/hariini`, `/anomali`.
- **Migrasi DB (dijalankan manual oleh owner di Supabase SQL Editor):**
  - `supabase/migrations/20261128_telegram_linking.sql`
  - `supabase/migrations/20261129_telegram_bot_sessions.sql`
- **Env Production (Cloudflare Runtime):**
  - Secret `TELEGRAM_BOT_TOKEN` (dipakai bersama bot & alert sistem)
  - Secret `TELEGRAM_WEBHOOK_SECRET` (buat dengan `openssl rand -hex 32`)
  - Variable `TELEGRAM_ADMIN_CHAT_ID` (`6607965919`)
- **Daftarkan Webhook Telegram (jalankan sekali):**
  ```bash
  curl -sS "https://api.telegram.org/bot<TOKEN>/setWebhook" -d "url=https://www.setorgmail.com/api/telegram/webhook" -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>" -d 'allowed_updates=["message","callback_query"]'
  ```
- **Catatan Operasional:** Notifikasi ringkasan/aktivitas admin (pengelompokan anti-spam >3 item dalam 10 menit, cek MDA rendah, antrean >20, ringkasan harian 07:00 WIB) berjalan lewat cron `*/5` di Worker production (latensi ≤ 5 menit). Worker staging tidak memiliki cron trigger (`triggers.crons: []`).
