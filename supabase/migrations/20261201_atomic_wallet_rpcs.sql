-- ============================================================================
-- Migration: Atomic Wallet Delta & Optimistic Balance Adjustment RPCs (K-5)
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.credit_wallet_atomic(
  p_user_id uuid,
  p_balance_delta bigint,
  p_earned_delta bigint DEFAULT 0,
  p_withdrawn_delta bigint DEFAULT 0
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance bigint;
BEGIN
  UPDATE public.wallets
  SET
    balance = GREATEST(0, COALESCE(balance, 0) + COALESCE(p_balance_delta, 0)),
    total_earned = GREATEST(0, COALESCE(total_earned, 0) + COALESCE(p_earned_delta, 0)),
    total_withdrawn = GREATEST(0, COALESCE(total_withdrawn, 0) + COALESCE(p_withdrawn_delta, 0)),
    updated_at = now()
  WHERE user_id = p_user_id
  RETURNING balance INTO v_new_balance;

  RETURN v_new_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.credit_wallet_atomic(uuid, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_atomic(uuid, bigint, bigint, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.adjust_wallet_balance_atomic(
  p_user_id uuid,
  p_expected_balance bigint,
  p_target_balance bigint
)
RETURNS TABLE(updated boolean, new_balance bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance bigint;
BEGIN
  IF p_target_balance IS NULL OR p_target_balance < 0 THEN
    RETURN QUERY SELECT false, NULL::bigint;
    RETURN;
  END IF;

  UPDATE public.wallets
  SET
    balance = p_target_balance,
    updated_at = now()
  WHERE user_id = p_user_id
    AND COALESCE(balance, 0) = COALESCE(p_expected_balance, 0)
  RETURNING balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RETURN QUERY SELECT false, NULL::bigint;
  ELSE
    RETURN QUERY SELECT true, v_new_balance;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_wallet_balance_atomic(uuid, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_wallet_balance_atomic(uuid, bigint, bigint) TO service_role;
