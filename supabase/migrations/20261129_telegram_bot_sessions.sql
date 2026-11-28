-- Telegram bot private wizard sessions (Tahap 5 & Tahap 3).
-- Dijalankan manual oleh owner di Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.telegram_bot_sessions (
  chat_id text PRIMARY KEY,
  state jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_telegram_bot_sessions_expires
  ON public.telegram_bot_sessions (expires_at);

ALTER TABLE public.telegram_bot_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_bot_sessions FROM anon, authenticated;
-- Tanpa policy: hanya service_role (server) yang bisa membaca/menulis.
