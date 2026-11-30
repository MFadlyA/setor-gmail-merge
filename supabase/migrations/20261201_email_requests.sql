-- Batch 4 (B-1): Fitur Request Email (kuota & harga khusus per kategori)
-- Idempotent migration. Jalankan di Supabase SQL Editor setelah backup & sebelum deploy.

CREATE TABLE IF NOT EXISTS public.email_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id text NOT NULL REFERENCES public.deposit_categories(id),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 100000),
  fulfilled_count integer NOT NULL DEFAULT 0 CHECK (fulfilled_count >= 0),
  price_per_account integer NOT NULL CHECK (price_per_account >= 500 AND price_per_account <= 100000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fulfilled', 'closed')),
  note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enforce at most ONE active request per category at database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_requests_one_active_per_category
  ON public.email_requests (category_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_email_requests_status_created
  ON public.email_requests (status, created_at DESC);

-- Link deposits to the active email request that priced them
ALTER TABLE public.deposits
  ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.email_requests(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_deposits_request_id
  ON public.deposits (request_id)
  WHERE request_id IS NOT NULL;

-- Row Level Security: public read active requests only, writes strictly via service_role / Admin API
ALTER TABLE public.email_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active email requests" ON public.email_requests;
CREATE POLICY "Public read active email requests"
  ON public.email_requests
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active');

REVOKE ALL ON TABLE public.email_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.email_requests TO anon, authenticated;
GRANT ALL ON TABLE public.email_requests TO service_role;

-- Atomic fulfillment counter increment & auto-transition to 'fulfilled' when quota is met
CREATE OR REPLACE FUNCTION public.increment_email_request_fulfilled(
  p_request_id uuid
)
RETURNS TABLE (
  id uuid,
  fulfilled_count integer,
  quantity integer,
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.email_requests er
  SET
    fulfilled_count = er.fulfilled_count + 1,
    status = CASE
      WHEN er.status = 'active' AND (er.fulfilled_count + 1) >= er.quantity THEN 'fulfilled'
      ELSE er.status
    END,
    updated_at = now()
  WHERE er.id = p_request_id
  RETURNING er.id, er.fulfilled_count, er.quantity, er.status;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_email_request_fulfilled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_email_request_fulfilled(uuid) TO service_role;
