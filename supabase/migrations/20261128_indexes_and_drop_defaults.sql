-- ============================================================================
-- Migration: Deposit Status Index + Drop Legacy Price/Amount Defaults
-- Date: 2026-11-28
-- Note: Checked entire codebase — every INSERT/UPSERT into `deposits` and
--       `setor_categories` supplies explicit `amount` and `price`.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_deposits_status_created
  ON public.deposits (status, created_at DESC);

ALTER TABLE public.deposits
  ALTER COLUMN amount DROP DEFAULT;

ALTER TABLE public.setor_categories
  ALTER COLUMN price DROP DEFAULT;
