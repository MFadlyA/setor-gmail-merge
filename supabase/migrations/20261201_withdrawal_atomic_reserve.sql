-- ============================================================================
-- Migration: Atomic Withdrawal Reserve RPC (T-2)
-- Serializes per-user and per-destination DANA withdrawals via advisory locks,
-- enforces cooldown, daily count limit, daily auto-disburse accumulation cap
-- (per user AND per DANA number), CAS wallet debit, and withdrawal row insert
-- within a single PostgreSQL transaction.
-- Date: 2026-12-01
-- Safe to run multiple times (100% idempotent)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reserve_withdrawal_atomic(
  p_user_id uuid,
  p_amount bigint,
  p_tax_fee bigint,
  p_net_amount bigint,
  p_expected_balance bigint,
  p_method text,
  p_account_number text,
  p_account_name text,
  p_start_of_wib_day timestamptz,
  p_max_per_day integer,
  p_auto_max_single bigint,
  p_auto_daily_cap bigint,
  p_cooldown_seconds integer DEFAULT 15
)
RETURNS TABLE(
  ok boolean,
  withdrawal_id uuid,
  auto_disburse_eligible boolean,
  error_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recent_count integer;
  v_inflight_count integer;
  v_daily_count integer;
  v_user_today_sum bigint;
  v_dest_today_sum bigint;
  v_auto_eligible boolean;
  v_debited_balance bigint;
  v_wd_id uuid;
  v_resp_code text;
  v_resp_msg text;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN QUERY SELECT false, NULL::uuid, false, 'INVALID_AMOUNT'::text;
    RETURN;
  END IF;

  -- Serialize concurrent requests for the same user and destination DANA number
  -- Lock in deterministic key order to avoid deadlocks.
  PERFORM pg_advisory_xact_lock(hashtext('wd_user:' || p_user_id::text));
  PERFORM pg_advisory_xact_lock(hashtext('wd_dest:' || COALESCE(p_account_number, '')));

  -- 1. Cooldown & active in-flight guard per user
  SELECT COUNT(*) INTO v_recent_count
  FROM public.withdrawals
  WHERE user_id = p_user_id
    AND created_at >= (now() - make_interval(secs => GREATEST(1, COALESCE(p_cooldown_seconds, 15))))
    AND status NOT IN ('rejected', 'failed');

  IF v_recent_count > 0 THEN
    RETURN QUERY SELECT false, NULL::uuid, false, 'COOLDOWN'::text;
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_inflight_count
  FROM public.withdrawals
  WHERE user_id = p_user_id
    AND status IN ('processing', 'pending')
    AND dana_response_code IN ('DISBURSING', 'ADMIN_DISBURSING')
    AND updated_at >= (now() - interval '120 seconds');

  IF v_inflight_count > 0 THEN
    RETURN QUERY SELECT false, NULL::uuid, false, 'IN_FLIGHT'::text;
    RETURN;
  END IF;

  -- 2. Authoritative daily withdrawal frequency check inside transaction
  SELECT COUNT(*) INTO v_daily_count
  FROM public.withdrawals
  WHERE user_id = p_user_id
    AND created_at >= p_start_of_wib_day
    AND status NOT IN ('rejected', 'failed');

  IF v_daily_count >= GREATEST(1, COALESCE(p_max_per_day, 3)) THEN
    RETURN QUERY SELECT false, NULL::uuid, false, 'DAILY_LIMIT'::text;
    RETURN;
  END IF;

  -- 3. Cumulative daily auto-disburse cap (per user AND per DANA account_number)
  SELECT COALESCE(SUM(amount), 0) INTO v_user_today_sum
  FROM public.withdrawals
  WHERE user_id = p_user_id
    AND created_at >= p_start_of_wib_day
    AND status NOT IN ('rejected', 'failed');

  SELECT COALESCE(SUM(amount), 0) INTO v_dest_today_sum
  FROM public.withdrawals
  WHERE account_number = p_account_number
    AND created_at >= p_start_of_wib_day
    AND status NOT IN ('rejected', 'failed');

  v_auto_eligible :=
    (p_amount <= p_auto_max_single)
    AND ((v_user_today_sum + p_amount) <= p_auto_daily_cap)
    AND ((v_dest_today_sum + p_amount) <= p_auto_daily_cap);

  -- 4. CAS wallet debit inside the same transaction
  UPDATE public.wallets
  SET
    balance = balance - p_amount,
    total_withdrawn = COALESCE(total_withdrawn, 0) + p_amount,
    updated_at = now()
  WHERE user_id = p_user_id
    AND balance = p_expected_balance
    AND balance >= p_amount
  RETURNING balance INTO v_debited_balance;

  IF v_debited_balance IS NULL THEN
    RETURN QUERY SELECT false, NULL::uuid, false, 'BALANCE_CONFLICT'::text;
    RETURN;
  END IF;

  -- 5. Insert withdrawal record atomically with the debit
  IF v_auto_eligible THEN
    v_resp_code := 'INQUIRY_OK';
    v_resp_msg := 'Memproses pencairan otomatis DANA';
  ELSE
    v_resp_code := 'WAIT_ADMIN_APPROVAL';
    IF p_amount > p_auto_max_single THEN
      v_resp_msg := 'Nominal di atas Rp' || p_auto_max_single::text || ' menunggu persetujuan Admin';
    ELSE
      v_resp_msg := 'Akumulasi penarikan otomatis harian mencapai batas; dialihkan ke persetujuan Admin';
    END IF;
  END IF;

  INSERT INTO public.withdrawals (
    user_id,
    amount,
    tax_fee,
    net_amount,
    method,
    account_number,
    account_name,
    status,
    dana_response_code,
    dana_response_message
  )
  VALUES (
    p_user_id,
    p_amount,
    p_tax_fee,
    p_net_amount,
    p_method,
    p_account_number,
    p_account_name,
    'processing',
    v_resp_code,
    v_resp_msg
  )
  RETURNING id INTO v_wd_id;

  RETURN QUERY SELECT true, v_wd_id, v_auto_eligible, NULL::text;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_withdrawal_atomic(
  uuid, bigint, bigint, bigint, bigint, text, text, text, timestamptz, integer, bigint, bigint, integer
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_withdrawal_atomic(
  uuid, bigint, bigint, bigint, bigint, text, text, text, timestamptz, integer, bigint, bigint, integer
) TO service_role;
