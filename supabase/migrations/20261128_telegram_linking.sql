-- Telegram bot linking (Tahap 1). Dijalankan manual oleh owner di Supabase SQL Editor.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS telegram_chat_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS telegram_linked_at timestamptz,
  ADD COLUMN IF NOT EXISTS notify_telegram boolean NOT NULL DEFAULT true;
-- Catatan: constraint UNIQUE di atas sudah membuat index untuk telegram_chat_id.

CREATE TABLE IF NOT EXISTS public.telegram_link_codes (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{6}$'),
  chat_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_telegram_link_codes_chat ON public.telegram_link_codes (chat_id);
CREATE INDEX IF NOT EXISTS idx_telegram_link_codes_expires ON public.telegram_link_codes (expires_at);
ALTER TABLE public.telegram_link_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_link_codes FROM anon, authenticated;
-- Tanpa policy: hanya service_role (server) yang bisa akses.

CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  -- Izinkan operasi internal database trigger (auth.uid() IS NULL) & service_role
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin') THEN
    IF auth.uid() IS NULL OR v_jwt_role = 'service_role' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Izinkan admin terverifikasi
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.id <> auth.uid() THEN
      RAISE EXCEPTION 'Akses ditolak: Tidak dapat membuat profil untuk pengguna lain.';
    END IF;
    NEW.role := 'User';
    NEW.telegram_chat_id := NULL;
    NEW.telegram_linked_at := NULL;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Akses ditolak: ID profil tidak dapat diubah.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Akses ditolak: Email profil tidak dapat diubah secara langsung.';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin untuk mengubah role akun.';
    END IF;
    IF NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id
       OR NEW.telegram_linked_at IS DISTINCT FROM OLD.telegram_linked_at THEN
      RAISE EXCEPTION 'Akses ditolak: Hubungan Telegram hanya dapat diubah melalui server.';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;
