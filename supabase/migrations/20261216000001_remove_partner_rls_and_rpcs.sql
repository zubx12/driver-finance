-- =============================================================================
-- Remove Partner Portal (Part 1): RLS policies, helper functions, and voucher RPC
-- =============================================================================

-- 1. Drop partner RLS policies across all tables
DROP POLICY IF EXISTS "partner_read_own" ON public.partners;
DROP POLICY IF EXISTS "partner_read_own" ON public.vehicle_partners;
DROP POLICY IF EXISTS "partner_read_linked" ON public.vehicles;
DROP POLICY IF EXISTS "partner_read_linked" ON public.rides;
DROP POLICY IF EXISTS "partner_read_linked" ON public.expenses;
DROP POLICY IF EXISTS "partner_read_linked" ON public.drivers;
DROP POLICY IF EXISTS "partner_read_linked" ON public.daily_summary;
DROP POLICY IF EXISTS "partner_read_linked" ON public.salary_calculations;
DROP POLICY IF EXISTS "partner_read_linked" ON public.salary_adjustments;
DROP POLICY IF EXISTS "partner_read_own" ON public.salary_calculation_shares;
DROP POLICY IF EXISTS "partner_read_own" ON public.settlements;
DROP POLICY IF EXISTS "partner_read_own" ON public.partner_voucher_shares;
DROP POLICY IF EXISTS "partner_read_linked" ON public.driver_vehicle_assignments;

-- Drop admin policies on soon-to-be-dropped partner tables
DROP POLICY IF EXISTS "admin_all" ON public.partners;
DROP POLICY IF EXISTS "admin_all" ON public.vehicle_partners;
DROP POLICY IF EXISTS "admin_all" ON public.salary_calculation_shares;
DROP POLICY IF EXISTS "admin_all" ON public.settlements;
DROP POLICY IF EXISTS "admin_all" ON public.partner_voucher_shares;
DROP POLICY IF EXISTS "admin_read" ON public.partner_voucher_shares;

-- 2. Drop partner views & RPCs
DROP VIEW IF EXISTS public.partner_settlement_view;

DROP FUNCTION IF EXISTS public.partner_period_summary(date);
DROP FUNCTION IF EXISTS public.partner_linked_on(uuid, date);
DROP FUNCTION IF EXISTS public.partner_linked_during(uuid, date, date);
DROP FUNCTION IF EXISTS public.partner_visible_driver_ids();
DROP FUNCTION IF EXISTS public.my_partner_vehicle_ids(boolean);
DROP FUNCTION IF EXISTS public.my_partner_id();

DROP FUNCTION IF EXISTS public.pay_out_voucher_share(uuid, text, text);
DROP FUNCTION IF EXISTS public.get_partner_vouchers(uuid);
DROP FUNCTION IF EXISTS public.pay_partner_settlement(uuid, text, text, text, boolean);
DROP FUNCTION IF EXISTS public.preview_partner_settlement(uuid);
DROP FUNCTION IF EXISTS public._settlement_vouchers(uuid);

-- 3. Voucher collection: admin or the ride's owning driver only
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
      collected_by = auth.uid(),
      collected_by_name = v_name,
      collected_by_role = v_role,
      collected_at = now(),
      updated_at = now()
  WHERE id = p_ride_id;
END;
$$;

REVOKE ALL ON FUNCTION public.collect_voucher(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_voucher(uuid) TO authenticated;
