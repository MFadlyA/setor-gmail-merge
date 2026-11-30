-- ============================================================
-- Setor Gmail — Migrasi skema v2 (FASE 2b: hapus kolom lama)
--
-- JALANKAN HANYA SETELAH:
--   1. migrasi-fase2a.sql sudah jalan dan terverifikasi, DAN
--   2. website Fase 2 sudah DEPLOY (create-deposit menulis ke
--      deposit_credentials, admin GET tidak lagi membaca
--      deposits.password / totp_secret / check_result / checked_at), DAN
--   3. bot v1.8 sudah jalan di home server dan minimal 1 run penuh
--      selesai tanpa error (cek /status + ringkasan Telegram).
--
-- Kalau salah satu belum beres, JANGAN jalankan file ini — kolom lama
-- masih dipakai website/bot lama dan menghapusnya akan merusak setor
-- baru (insert password gagal) serta halaman admin (checked_at hilang).
--
-- YANG DIHAPUS dari deposits: password, totp_secret, check_result,
-- checked_at. Penggantinya:
--   password + totp_secret -> deposit_credentials (Fase 2a)
--   check_result + checked_at -> deposit_checks (riwayat per cek;
--     "terakhir diperiksa" = baris deposit_checks terbaru per deposit)
--
-- Catatan: kolom note TIDAK disentuh. Note lama mungkin masih berisi
-- "Password: ..." / "2FA: ..." dari fallback insert lama — biarkan,
-- tampilan admin sudah menyaringnya.
-- ============================================================

BEGIN;

-- ================= 0. PRA-SYARAT =================
DO $$
DECLARE
  n_orphan int;
BEGIN
  -- Tidak boleh ada kredensial di deposits yang belum pindah.
  -- (Normalnya 0: Fase 2a sudah backfill semua + website Fase 2 tidak
  --  lagi menulis kolom lama. Kalau > 0, pindahkan dulu secara manual.)
  SELECT count(*) INTO n_orphan
  FROM public.deposits d
  WHERE (d.password IS NOT NULL OR d.totp_secret IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.deposit_credentials c WHERE c.deposit_id = d.id
    );
  IF n_orphan > 0 THEN
    RAISE EXCEPTION 'Ada % baris deposits dengan kredensial yang belum ada di deposit_credentials. Pindahkan dulu, jangan lanjut.', n_orphan;
  END IF;
  RAISE NOTICE 'Pra-syarat Fase 2b lolos.';
END $$;

-- ================= 1. Hapus kolom lama =================
ALTER TABLE public.deposits DROP COLUMN IF EXISTS password;
ALTER TABLE public.deposits DROP COLUMN IF EXISTS totp_secret;
ALTER TABLE public.deposits DROP COLUMN IF EXISTS check_result;
ALTER TABLE public.deposits DROP COLUMN IF EXISTS checked_at;

COMMIT;

-- ================= 2. VERIFIKASI =================
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'deposits'
-- ORDER BY ordinal_position;
--   -> TIDAK BOLEH ada password / totp_secret / check_result /
--      checked_at lagi. Kolom yang tersisa antara lain:
--      id, user_id, gmail, normalized_gmail, category_id, status,
--      check_status, amount, note, contact_info, created_at, updated_at.
--
-- LANGKAH TERAKHIR SETELAH INI: buat ulang supabase/schema.sql dari
-- DB live (Supabase Dashboard -> Database -> ... atau pg_dump skema),
-- supaya repo dan live cocok lagi. Hapus juga tabel yang tidak pernah
-- di-deploy dari schema.sql: referral_missions, referrals,
-- bonus_history.
