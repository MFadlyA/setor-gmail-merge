-- ============================================================
-- Setor Gmail — Migrasi skema v2 (FASE 2a) — FINAL 2026-11-30
--
-- CARA PAKAI (urutan rollout ada di rencana-rollout-fase2-v18.md):
--   1. Jalankan dulu cek-pra-fase2.sql (read-only). Semua harus lolos.
--   2. Backup Supabase (Dashboard -> Database -> Backups).
--   3. Hentikan bot checker (systemd stop setor-gmail-bot).
--   4. Jalankan SELURUH file ini di Supabase SQL Editor.
--   5. Deploy website Fase 2 + bot v1.8, verifikasi, BARU jalankan
--      migrasi-fase2b.sql (hapus kolom lama).
--
-- SIFAT: file ini TIDAK menghapus kolom password / totp_secret /
-- check_result / checked_at dari deposits. Kolom-kolom itu tetap ada
-- sampai Fase 2b, supaya bot v1.7 (kalau belum sempat update) dan
-- website lama masih bisa jalan selama transisi. Bot v1.8 membaca
-- kredensial dari deposit_credentials dulu, fallback ke kolom lama.
--
-- KONTRAK BARU (disepakati di README-skema-v2.md):
--   deposits.status       = keputusan ADMIN saja:
--                           pending | checking | accepted | rejected
--   deposits.check_status = hasil BOT:
--                           pending | live | dead |
--                           need_2fa | need_phone_verify |
--                           captcha_checkpoint | unknown
--   Akun problem (need_2fa / need_phone_verify / captcha /
--   unknown) TIDAK LAGI disimpan di status — status-nya kembali
--   'pending' (menunggu admin/penyetor), hasil bot-nya tersimpan
--   di check_status + deposit_checks.
--   Bot LIVE -> check_status='live', status TETAP 'pending':
--   admin yang Terima via PATCH (di situlah kredit wallet terjadi).
--   Ini sekaligus memperbaiki celah lama: bot v1.7 menulis
--   status='diterima' langsung ke DB dan MELEWATI kode kredit wallet
--   yang hanya ada di PATCH admin.
--
-- PENYIMPANGAN dari README-skema-v2.md (satu, beralasan):
--   README memetakan status lama 'dicek' -> 'checking'. Diubah jadi
--   'dicek' -> 'pending', karena 'checking' adalah status TRANSIEN
--   (hanya saat bot sedang mengecek akun itu). Tidak ada cek yang
--   sedang berjalan saat migrasi, jadi 'pending' yang benar.
--
-- FAIL-FAST: blok DO di bagian 0 melempar EXCEPTION dan membatalkan
-- migrasi kalau ada kondisi yang belum beres. Kalau gagal di sini,
-- TIDAK ADA perubahan yang tersimpan (satu transaksi SQL Editor).
--
-- ROLLBACK 2a (bila harus kembali ke v1.7 + website lama):
--   ALTER TABLE public.deposit_categories RENAME TO setor_categories;
--   ALTER TABLE public.deposits DROP CONSTRAINT deposits_status_check;
--   UPDATE public.deposits SET status = 'diterima' WHERE status = 'accepted';
--   UPDATE public.deposits SET status = 'ditolak'  WHERE status = 'rejected';
--   UPDATE public.deposits SET status = check_status
--     WHERE status = 'pending' AND check_status IN
--     ('need_2fa','need_phone_verify','captcha_checkpoint','unknown');
--   -- (baris 'dicek' yang dipetakan ke 'pending' tidak bisa dibedakan
--   --  lagi dari pending asli — itu satu-satunya info yang hilang.)
--   DROP TABLE public.deposit_credentials;
--   -- deposit_batches + batch_id TIDAK bisa dikembalikan dari migrasi
--   -- ini (tabelnya kosong — buat ulang dari schema.sql lama bila perlu).
--   -- Trigger sync Fase 1: jalankan ulang bagian 5 migrasi-v2.sql.
--   Lalu deploy ulang website lama + bot v1.7.
-- ============================================================

BEGIN;

-- ================= 0. PRA-SYARAT (gagal = batal, tanpa perubahan) =================
DO $$
DECLARE
  n_batches int;
  n_non_dana_wd int;
  n_non_dana_wallet int;
  n_bad_status int;
  has_check_status boolean;
  has_deposit_checks boolean;
BEGIN
  -- Fase 1 harus sudah jalan (kolom check_status + tabel deposit_checks ada).
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'deposits'
      AND column_name = 'check_status'
  ) INTO has_check_status;
  IF NOT has_check_status THEN
    RAISE EXCEPTION 'Fase 1 belum jalan: kolom deposits.check_status tidak ada. Jalankan migrasi-v2.sql (Fase 1) dulu.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'deposit_checks'
  ) INTO has_deposit_checks;
  IF NOT has_deposit_checks THEN
    RAISE EXCEPTION 'Fase 1 belum jalan: tabel deposit_checks tidak ada. Jalankan migrasi-v2.sql (Fase 1) dulu.';
  END IF;

  -- deposit_batches harus kosong (tabel mati, 0 referensi di kode).
  SELECT count(*) INTO n_batches FROM public.deposit_batches;
  IF n_batches > 0 THEN
    RAISE EXCEPTION 'deposit_batches masih berisi % baris. Jangan hapus dulu — laporkan ke admin.', n_batches;
  END IF;

  -- Tidak boleh ada WD / e-wallet non-DANA (Fase 2 mempersempit ke DANA saja).
  SELECT count(*) INTO n_non_dana_wd
  FROM public.withdrawals WHERE lower(method) <> 'dana';
  IF n_non_dana_wd > 0 THEN
    RAISE EXCEPTION 'Ada % penarikan dengan method bukan DANA. Selesaikan/migrasikan dulu sebelum Fase 2.', n_non_dana_wd;
  END IF;

  -- saved_ewallets: tabel SUDAH DIHAPUS 2026-11-28 (cleanup) — tidak ada lagi e-wallet tersimpan, guard ini dilewati.

  -- Nilai status deposits harus yang dikenal (kalau ada yang aneh, berhenti).
  SELECT count(*) INTO n_bad_status FROM public.deposits
  WHERE lower(status) NOT IN (
    'pending', 'dicek', 'checking',
    'diterima', 'accepted', 'ditolak', 'rejected',
    'need_2fa', 'need_phone_verify', 'captcha_checkpoint', 'unknown'
  );
  IF n_bad_status > 0 THEN
    RAISE EXCEPTION 'Ada % baris deposits dengan status tak dikenal. Cek dulu: SELECT DISTINCT status FROM deposits.', n_bad_status;
  END IF;

  RAISE NOTICE 'Pra-syarat Fase 2a lolos: batches=0, non-DANA=0, status dikenal semua.';
END $$;

-- ================= 1. Tabel kredensial terpisah =================
-- password + totp_secret pindah ke sini. Hanya service_role yang bisa
-- baca (RLS tanpa policy = tolak semua untuk anon/authenticated;
-- service_role bypass RLS). Website + bot pakai service_role key.
CREATE TABLE IF NOT EXISTS public.deposit_credentials (
  deposit_id  uuid PRIMARY KEY REFERENCES public.deposits(id) ON DELETE CASCADE,
  password    text,
  totp_secret text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Backfill dari kolom lama (password boleh NULL untuk akun lama yang
-- pakai password default CMS; totp_secret wajib di alur setor baru).
INSERT INTO public.deposit_credentials (deposit_id, password, totp_secret)
SELECT id, password, totp_secret FROM public.deposits
ON CONFLICT (deposit_id) DO NOTHING;

-- Verifikasi: setiap deposits yang punya password/totp HARUS punya baris
-- kredensial. Kalau ada yang hilang, batalkan migrasi.
DO $$
DECLARE
  n_missing int;
BEGIN
  SELECT count(*) INTO n_missing
  FROM public.deposits d
  WHERE (d.password IS NOT NULL OR d.totp_secret IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.deposit_credentials c WHERE c.deposit_id = d.id
    );
  IF n_missing > 0 THEN
    RAISE EXCEPTION 'Backfill deposit_credentials gagal: % baris kehilangan kredensial.', n_missing;
  END IF;
  RAISE NOTICE 'Backfill deposit_credentials OK.';
END $$;

-- ================= 2. Ganti nama tabel kategori =================
-- RENAME TABLE ikut memindahkan FK yang menunjuk ke tabel ini
-- (deposits.category_id, deposit_batches.category_id).
ALTER TABLE public.setor_categories RENAME TO deposit_categories;

-- ================= 3. Status deposits -> English (keputusan admin) =================
-- 3a. Akun problem keluar dari status -> kembali 'pending',
--     hasil bot-nya sudah tersimpan di check_status (Fase 1).
UPDATE public.deposits SET status = 'pending'
WHERE lower(status) IN ('need_2fa', 'need_phone_verify', 'captcha_checkpoint', 'unknown');

-- 3b. Nilai lama -> English. 'dicek' -> 'pending' (lihat header: 'checking'
--     itu transien, tidak ada cek berjalan saat migrasi).
UPDATE public.deposits SET status = 'pending'   WHERE lower(status) = 'dicek';
UPDATE public.deposits SET status = 'accepted'  WHERE lower(status) = 'diterima';
UPDATE public.deposits SET status = 'rejected'  WHERE lower(status) = 'ditolak';

-- 3c. Constraint baru. Constraint lama sudah dicabut di Fase 1.
ALTER TABLE public.deposits DROP CONSTRAINT IF EXISTS deposits_status_check;
ALTER TABLE public.deposits
  ADD CONSTRAINT deposits_status_check
    CHECK (status IN ('pending', 'checking', 'accepted', 'rejected'));

-- 3d. Pastikan constraint check_status ada (dari Fase 1; dibuat ulang
--     kalau entah kenapa hilang).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'deposits_check_status_check'
  ) THEN
    ALTER TABLE public.deposits
      ADD CONSTRAINT deposits_check_status_check
        CHECK (check_status IN (
          'pending', 'live', 'dead',
          'need_2fa', 'need_phone_verify', 'captcha_checkpoint', 'unknown'
        ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_deposits_check_status
  ON public.deposits (check_status, created_at DESC);

-- ================= 4. Withdrawals -> English, DANA saja =================
UPDATE public.withdrawals SET status = 'processing' WHERE lower(status) = 'diproses';
UPDATE public.withdrawals SET status = 'success'    WHERE lower(status) IN ('berhasil', 'success');
UPDATE public.withdrawals SET status = 'rejected'   WHERE lower(status) IN ('ditolak', 'rejected');
-- 'failed' dan 'pending' sudah English, dibiarkan.

ALTER TABLE public.withdrawals DROP CONSTRAINT IF EXISTS withdrawals_status_check;
ALTER TABLE public.withdrawals
  ADD CONSTRAINT withdrawals_status_check
    CHECK (status IN ('pending', 'processing', 'success', 'rejected', 'failed'));

ALTER TABLE public.withdrawals DROP CONSTRAINT IF EXISTS withdrawals_method_check;
ALTER TABLE public.withdrawals
  ADD CONSTRAINT withdrawals_method_check CHECK (method = 'DANA');

-- saved_ewallets: tabel SUDAH DIHAPUS 2026-11-28 — tidak ada constraint yang perlu ditambah.

-- ================= 5. Kosakata email_checker_logs — DILEWATI =================
-- Tabel email_checker_logs SUDAH DIHAPUS 2026-11-28 (cleanup) — tidak ada yang perlu di-UPDATE.

-- ================= 6. Hapus deposit_batches (sudah dipastikan kosong) =================
-- Hapus FK apa pun yang menunjuk ke batch_id dulu (nama constraint di
-- live bisa berbeda dari schema.sql — cari dinamis, jangan mengandalkan
-- satu nama).
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.deposits'::regclass
      AND pg_get_constraintdef(oid) ILIKE '%batch_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.deposits DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE public.deposits DROP COLUMN IF EXISTS batch_id;
DROP TABLE IF EXISTS public.deposit_batches;

-- ================= 7. RLS tabel baru =================
-- Tanpa policy = tolak semua untuk anon/authenticated. service_role
-- (website supabaseAdmin + bot) bypass RLS dan tetap bisa baca/tulis.
ALTER TABLE public.deposit_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deposit_credentials ENABLE ROW LEVEL SECURITY;

-- ================= 8. Cabut trigger sinkron Fase 1 =================
-- Bot v1.8 menulis check_status langsung; trigger lama akan menimpa
-- hasil bot dari kolom status dan merusak kontrak baru.
DROP TRIGGER IF EXISTS trg_sync_deposit_check_status ON public.deposits;
DROP FUNCTION IF EXISTS public.sync_deposit_check_status();

COMMIT;

-- ================= 9. VERIFIKASI (jalankan, baca hasilnya) =================
-- SELECT status, count(*) FROM public.deposits GROUP BY 1 ORDER BY 1;
--   -> hanya pending / checking / accepted / rejected. 'checking' harus 0
--      (tidak ada cek berjalan saat migrasi).
-- SELECT check_status, count(*) FROM public.deposits GROUP BY 1 ORDER BY 1;
--   -> pending / live / dead / need_2fa / need_phone_verify /
--      captcha_checkpoint / unknown.
-- SELECT count(*) FROM public.deposit_credentials;
--   -> sama dengan jumlah deposits yang punya password/totp_secret.
-- SELECT count(*) FROM public.deposit_checks;
--   -> sama seperti sebelum migrasi (tidak berubah).
-- SELECT to_regclass('public.deposit_categories'),
--        to_regclass('public.setor_categories'),
--        to_regclass('public.deposit_batches');
--   -> deposit_categories ada, setor_categories + deposit_batches NULL.
-- SELECT count(*) FROM public.deposits WHERE status IN
--   ('diterima','ditolak','dicek','need_2fa','need_phone_verify',
--    'captcha_checkpoint','unknown');
--   -> harus 0.
