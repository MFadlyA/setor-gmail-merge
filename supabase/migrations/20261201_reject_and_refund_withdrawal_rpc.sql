-- ============================================================================
-- Migration: Atomic Reject + Refund Withdrawal RPC (T-7)
-- Combines marking a failed withdrawal as `rejected` and calling
-- `public.refund_withdrawal_atomic` inside ONE PostgreSQL transaction so a
-- refund failure automatically rolls back the status transition (leaving the
-- withdrawal in `processing` for recovery/reconciliation instead of losing funds).
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reject_and_refund_withdrawal_atomic(
  p_withdrawal_id uuid,
  p_user_id uuid,
  p_amount bigint,
  p_partner_ref text,
  p_response_code text,
  p_response_message text,
  p_admin_note text
)
RETURNS TABLE(transitioned boolean, refunded boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wd_id uuid;
  v_refunded boolean;
BEGIN
  UPDATE public.withdrawals
  SET
    status = 'rejected',
    updated_at = now(),
    dana_partner_reference_no = COALESCE(p_partner_ref, dana_partner_reference_no),
    dana_response_code = p_response_code,
    dana_response_message = p_response_message,
    dana_checked_at = now(),
    admin_note = p_admin_note
  WHERE id = p_withdrawal_id
    AND user_id = p_user_id
    AND status IN ('processing', 'pending')
  RETURNING id INTO v_wd_id;

  IF v_wd_id IS NULL THEN
    RETURN QUERY SELECT false, false;
    RETURN;
  END IF;

  -- Runs in the same transaction: any exception here rolls back the `rejected` update above
  v_refunded := public.refund_withdrawal_atomic(
    p_withdrawal_id,
    p_user_id,
    p_amount,
    'Refund penarikan'
  );

  RETURN QUERY SELECT true, COALESCE(v_refunded, false);
END;
$$;

REVOKE ALL ON FUNCTION public.reject_and_refund_withdrawal_atomic(
  uuid, uuid, bigint, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reject_and_refund_withdrawal_atomic(
  uuid, uuid, bigint, text, text, text, text
) TO service_role;
