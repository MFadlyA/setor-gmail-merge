-- ============================================================================
-- Migration: Persistent Security & Admin Audit Logs (`public.audit_logs`)
-- Date: 2026-11-28
-- Note: Run manually by user in Supabase SQL Editor after backup.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  event text NOT NULL,
  target_id text,
  ip text,
  country text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_event_created
  ON public.audit_logs (event, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_email
  ON public.audit_logs (actor_email, created_at DESC);

-- RLS enabled with NO policies for anon/authenticated -> strictly service_role only
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.audit_logs TO service_role;
