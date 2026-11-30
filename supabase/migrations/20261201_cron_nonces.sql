-- ============================================================================
-- Migration: Persistent Cron Anti-Replay Nonces Table (S-4 susulan)
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cron_nonces (
  sig_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_cron_nonces_expires_at
  ON public.cron_nonces (expires_at);

ALTER TABLE public.cron_nonces ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cron_nonces FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.cron_nonces TO service_role;
