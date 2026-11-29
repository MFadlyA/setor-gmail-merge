-- ============================================================================
-- Migration: End-to-End User Activity Logs (`public.user_activity_logs`)
-- Date: 2026-11-29
-- Note: Run manually by user in Supabase SQL Editor after backup.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  event text NOT NULL,
  target_id text,
  target_type text,
  ip text,
  country text,
  user_agent text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_actor_created
  ON public.user_activity_logs (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_email_created
  ON public.user_activity_logs (actor_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_event_created
  ON public.user_activity_logs (event, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_created_at
  ON public.user_activity_logs (created_at DESC);

-- RLS enabled with NO policies for anon/authenticated -> strictly service_role only
ALTER TABLE public.user_activity_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_activity_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_activity_logs TO service_role;
