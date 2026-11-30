-- ============================================================================
-- Migration: Persistent Rate Limiting Table & Atomic Increment RPC (H-7)
-- Shared across all Cloudflare Worker isolates/PoPs for financial & auth routes.
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.rate_limits (
  scope text NOT NULL,
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, key, window_start)
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start
  ON public.rate_limits (window_start);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.increment_rate_limit(
  p_scope text,
  p_key text,
  p_window_start timestamptz
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.rate_limits (scope, key, window_start, count)
  VALUES (p_scope, p_key, p_window_start, 1)
  ON CONFLICT (scope, key, window_start)
  DO UPDATE SET count = public.rate_limits.count + 1
  RETURNING count INTO v_count;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_rate_limit(text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_rate_limit(text, text, timestamptz) TO service_role;
