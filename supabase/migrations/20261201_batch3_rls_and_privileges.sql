-- ============================================================================
-- Migration: Batch 3 — RLS Hardening, Privilege Revocation & Bot State Isolation
-- Addresses S-1 (isolate telegram_bot_state from public app_settings) and
-- S-2 (REVOKE ALL on internal tables/functions + deduplicate legacy RLS policies).
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

-- 1. Dedicated service-role-only table for internal Telegram bot state (S-1)
CREATE TABLE IF NOT EXISTS public.telegram_bot_state (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.telegram_bot_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.telegram_bot_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_bot_state TO service_role;

-- Migrate existing state from public.app_settings if present
INSERT INTO public.telegram_bot_state (key, value, updated_at)
SELECT
  'default',
  CASE
    WHEN pg_typeof(value)::text = 'jsonb' THEN value::jsonb
    ELSE COALESCE(NULLIF(value::text, '')::jsonb, '{}'::jsonb)
  END,
  COALESCE(updated_at, now())
FROM public.app_settings
WHERE key = 'telegram_bot_state'
ON CONFLICT (key) DO NOTHING;

DELETE FROM public.app_settings WHERE key = 'telegram_bot_state';

-- Restrict public SELECT on app_settings strictly to `site_config`
DROP POLICY IF EXISTS "Public read settings" ON public.app_settings;
DROP POLICY IF EXISTS app_settings_read_all ON public.app_settings;
DROP POLICY IF EXISTS app_settings_read_site_config ON public.app_settings;

CREATE POLICY app_settings_read_site_config
  ON public.app_settings
  FOR SELECT
  USING (key = 'site_config');

-- 2. Defense-in-depth REVOKE ALL on sensitive internal tables (S-2)
REVOKE ALL ON TABLE public.deposit_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.deposit_credentials TO service_role;

REVOKE ALL ON TABLE public.deposit_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.deposit_checks TO service_role;

REVOKE ALL ON TABLE public.dana_webhook_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.dana_webhook_logs TO service_role;

REVOKE ALL ON TABLE public.telegram_bot_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_bot_sessions TO service_role;

REVOKE ALL ON TABLE public.telegram_link_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_link_codes TO service_role;

-- 3. Restrict internal trigger/helper functions (keep is_admin executable for authenticated RLS)
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profile_privileged_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- 4. Remove duplicate legacy SELECT/UPDATE RLS policies (modern policies remain active)
DROP POLICY IF EXISTS "Public read categories" ON public.deposit_categories;
DROP POLICY IF EXISTS "User read own profile" ON public.profiles;
DROP POLICY IF EXISTS "User update own profile" ON public.profiles;
DROP POLICY IF EXISTS "User read own transactions" ON public.transactions;
DROP POLICY IF EXISTS "User read own wallet" ON public.wallets;
