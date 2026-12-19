-- =============================================================================
-- Migration: Voucher Collection Options (Driver vs Office) + Company Month-End Bulk Collect
-- =============================================================================

-- 1. Track who is expected to collect an outstanding voucher ('undecided', 'driver', 'office').
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS collection_mode text NOT NULL DEFAULT 'undecided';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'rides_collection_mode_check'
  ) THEN
    ALTER TABLE public.rides
      ADD CONSTRAINT rides_collection_mode_check
      CHECK (collection_mode IN ('undecided', 'driver', 'office'));
  END IF;
END $$;

-- 2. Driver/admin helper to flag an outstanding voucher as 'office' (company pays office) or 'driver'.
CREATE OR REPLACE FUNCTION public.set_voucher_collection_mode(
  p_ride_id uuid,
  p_mode text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ride public.rides%ROWTYPE;
BEGIN
  IF p_mode NOT IN ('driver', 'office') THEN
    RAISE EXCEPTION 'Invalid collection mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ride FROM rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ride not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_ride.payment_method <> 'Voucher' OR v_ride.payment_status <> 'Outstanding' THEN
    RAISE EXCEPTION 'Only outstanding voucher rides can be updated' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_admin() AND v_ride.driver_id IS DISTINCT FROM public.my_driver_id() THEN
    RAISE EXCEPTION 'You are not allowed to update this voucher' USING ERRCODE = '42501';
  END IF;

  UPDATE rides
  SET collection_mode = p_mode,
      updated_at = now()
  WHERE id = p_ride_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_voucher_collection_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_voucher_collection_mode(uuid, text) TO authenticated;

-- 3. Update collect_voucher to also sync collection_mode accurately.
CREATE OR REPLACE FUNCTION public.collect_voucher(p_ride_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ride public.rides%ROWTYPE;
  v_role text;
  v_name text;
BEGIN
  SELECT * INTO v_ride FROM rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ride not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_ride.payment_method <> 'Voucher' OR v_ride.payment_status <> 'Outstanding' THEN
    RAISE EXCEPTION 'Only outstanding voucher rides can be marked as collected'
      USING ERRCODE = '22023';
  END IF;

  IF public.is_admin() THEN
    v_role := 'admin';
    v_name := coalesce(auth.jwt() -> 'user_metadata' ->> 'name', 'Admin');
  ELSIF v_ride.driver_id = public.my_driver_id() THEN
    v_role := 'driver';
    SELECT name INTO v_name FROM drivers WHERE id = v_ride.driver_id;
  ELSE
    RAISE EXCEPTION 'You are not allowed to collect this voucher' USING ERRCODE = '42501';
  END IF;

  UPDATE rides
  SET payment_status = 'Collected',
      collection_mode = CASE WHEN v_role = 'admin' THEN 'office' ELSE 'driver' END,
      collected_by = auth.uid(),
      collected_by_name = v_name,
      collected_by_role = v_role,
      collected_at = now(),
      updated_at = now()
  WHERE id = p_ride_id;
END;
$$;

-- 4. Admin bulk collection for all outstanding vouchers of a company (optionally scoped to date range).
CREATE OR REPLACE FUNCTION public.collect_company_vouchers(
  p_payer_id uuid DEFAULT NULL,
  p_payer_name text DEFAULT NULL,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer := 0;
  v_admin_name text;
BEGIN
  PERFORM public._require_admin();

  IF p_payer_id IS NULL AND nullif(trim(coalesce(p_payer_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Company / payer is required' USING ERRCODE = '22023';
  END IF;

  v_admin_name := coalesce(nullif(auth.jwt() -> 'user_metadata' ->> 'name', ''), 'Admin');

  UPDATE rides
  SET payment_status = 'Collected',
      collection_mode = 'office',
      collected_by = auth.uid(),
      collected_by_name = v_admin_name,
      collected_by_role = 'admin',
      collected_at = now(),
      updated_at = now()
  WHERE payment_method = 'Voucher'
    AND payment_status = 'Outstanding'
    AND (p_from IS NULL OR ride_date >= p_from)
    AND (p_to IS NULL OR ride_date <= p_to)
    AND (
      (p_payer_id IS NOT NULL AND payer_id = p_payer_id)
      OR (
        p_payer_id IS NULL
        AND (
          (lower(trim(p_payer_name)) = 'unknown payer' AND payer_id IS NULL AND nullif(trim(coalesce(payer_name, '')), '') IS NULL)
          OR lower(trim(coalesce(payer_name, ''))) = lower(trim(p_payer_name))
        )
      )
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.collect_company_vouchers(uuid, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_company_vouchers(uuid, text, date, date) TO authenticated;

-- 5. Month-end summary of open company vouchers grouped by payer.
CREATE OR REPLACE FUNCTION public.get_month_company_vouchers(p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_end date := (date_trunc('month', p_month::timestamp) + interval '1 month - 1 day')::date;
BEGIN
  PERFORM public._require_admin();

  RETURN (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'payer_id', grp.payer_id,
          'payer_name', grp.payer_name,
          'count', grp.cnt,
          'office_flagged_count', grp.office_cnt,
          'total', grp.total
        )
        ORDER BY grp.total DESC, grp.payer_name
      ),
      '[]'::jsonb
    )
    FROM (
      SELECT
        r.payer_id,
        coalesce(p.name, nullif(trim(r.payer_name), ''), 'Unknown Payer') AS payer_name,
        count(*)::integer AS cnt,
        count(*) FILTER (WHERE r.collection_mode = 'office')::integer AS office_cnt,
        coalesce(sum(r.amount), 0) AS total
      FROM rides r
      LEFT JOIN payers p ON p.id = r.payer_id
      WHERE r.payment_method = 'Voucher'
        AND r.payment_status = 'Outstanding'
        AND r.ride_date BETWEEN v_start AND v_end
      GROUP BY r.payer_id, coalesce(p.name, nullif(trim(r.payer_name), ''), 'Unknown Payer')
    ) grp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_month_company_vouchers(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_month_company_vouchers(date) TO authenticated;
