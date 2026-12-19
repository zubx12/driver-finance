-- =============================================================================
-- Safe Delete (Clear & Delete) for Drivers and Vehicles When Dues Are Clear
-- =============================================================================
-- Rules:
--   1. Never delete any driver or vehicle with unsettled balances, pending
--      handovers, open corrections, draft payouts, or open driver/vehicle dues.
--   2. If the entity has ZERO financial history (0 rides, expenses, handovers,
--      settlements, pay calculations, or adjustments), hard-delete cleanly.
--   3. If the entity HAS historical financial records AND all dues = SAR 0,
--      archive-delete it (`deleted_at`, `deleted_by`, revoke Auth login for
--      drivers, free unique username/phone/iqama/plate via partial indexes)
--      so all historical ledgers and monthly reports stay 100% accurate while
--      the deleted entity is removed from active lists, search, and dropdowns.
-- =============================================================================

-- 1. Archive-delete metadata columns
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES auth.users(id);

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES auth.users(id);

-- 2. Partial unique indexes so deleted records release username / phone / iqama / plate
ALTER TABLE public.drivers DROP CONSTRAINT IF EXISTS drivers_username_key;
ALTER TABLE public.drivers DROP CONSTRAINT IF EXISTS drivers_phone_key;
DROP INDEX IF EXISTS public.idx_drivers_iqama_unique;
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_plate_number_key;

CREATE UNIQUE INDEX IF NOT EXISTS drivers_username_active_unique
  ON public.drivers (username)
  WHERE username IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS drivers_phone_active_unique
  ON public.drivers (phone)
  WHERE phone IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_iqama_unique
  ON public.drivers (iqama_number)
  WHERE iqama_number IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS vehicles_plate_active_unique
  ON public.vehicles (plate_number)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_drivers_not_deleted
  ON public.drivers (name)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_vehicles_not_deleted
  ON public.vehicles (make, plate_number)
  WHERE deleted_at IS NULL;

-- 3. Deleted drivers can no longer authenticate through RLS
CREATE OR REPLACE FUNCTION public.my_driver_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id FROM public.drivers
  WHERE linked_auth_id = auth.uid()
    AND status <> 'Left'
    AND deleted_at IS NULL
  ORDER BY created_at
  LIMIT 1
$$;

-- 4. Driver pre-delete clearance check
CREATE OR REPLACE FUNCTION public.check_driver_delete_eligibility(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_driver public.drivers%ROWTYPE;
  v_vehicle_label text;
  v_live jsonb;
  v_balance numeric(12,2) := 0;
  v_submitted_handovers integer := 0;
  v_submitted_amount numeric(12,2) := 0;
  v_pending_corrections integer := 0;
  v_driver_vouchers integer := 0;
  v_driver_vouchers_amount numeric(12,2) := 0;
  v_has_history boolean := false;
  v_checks jsonb := '[]'::jsonb;
  v_eligible boolean := true;
BEGIN
  PERFORM public._require_admin();

  SELECT * INTO v_driver FROM public.drivers WHERE id = p_driver_id;
  IF NOT FOUND OR v_driver.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Driver not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  IF v_driver.vehicle_id IS NOT NULL THEN
    SELECT format('%s %s (%s)', v.make, v.model, v.plate_number)
    INTO v_vehicle_label
    FROM public.vehicles v
    WHERE v.id = v_driver.vehicle_id;
  END IF;

  v_live := public.get_driver_live_balance(p_driver_id);
  v_balance := coalesce((v_live ->> 'running_balance')::numeric(12,2), 0);

  SELECT count(*)::integer, coalesce(sum(amount), 0)
  INTO v_submitted_handovers, v_submitted_amount
  FROM public.cash_handovers
  WHERE driver_id = p_driver_id AND status = 'submitted';

  SELECT count(*)::integer
  INTO v_pending_corrections
  FROM public.correction_requests
  WHERE driver_id = p_driver_id AND status = 'pending';

  SELECT count(*)::integer, coalesce(sum(amount), 0)
  INTO v_driver_vouchers, v_driver_vouchers_amount
  FROM public.rides
  WHERE driver_id = p_driver_id
    AND payment_method = 'Voucher'
    AND payment_status = 'Outstanding'
    AND coalesce(collection_mode, 'undecided') = 'driver';

  v_has_history := (
    EXISTS (SELECT 1 FROM public.rides WHERE driver_id = p_driver_id)
    OR EXISTS (SELECT 1 FROM public.expenses WHERE driver_id = p_driver_id)
    OR EXISTS (SELECT 1 FROM public.cash_handovers WHERE driver_id = p_driver_id)
    OR EXISTS (SELECT 1 FROM public.driver_settlements WHERE driver_id = p_driver_id)
    OR EXISTS (SELECT 1 FROM public.driver_pay_calculations WHERE driver_id = p_driver_id)
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'balance',
    'label', 'Driver balance cleared',
    'ok', v_balance = 0,
    'detail', CASE
      WHEN v_balance = 0 THEN 'SAR 0 — all dues clear'
      WHEN v_balance > 0 THEN format('Driver owes company SAR %s', to_char(v_balance, 'FM999,999,990.##'))
      ELSE format('Company owes driver SAR %s', to_char(-v_balance, 'FM999,999,990.##'))
    END,
    'href', format('/admin/drivers/%s?tab=cash', p_driver_id)
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'handovers',
    'label', 'No cash handovers waiting review',
    'ok', v_submitted_handovers = 0,
    'detail', CASE
      WHEN v_submitted_handovers = 0 THEN 'None waiting'
      ELSE format('%s waiting (SAR %s)', v_submitted_handovers, to_char(v_submitted_amount, 'FM999,999,990.##'))
    END,
    'href', '/admin/inbox?tab=handovers'
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'corrections',
    'label', 'No open correction requests',
    'ok', v_pending_corrections = 0,
    'detail', CASE
      WHEN v_pending_corrections = 0 THEN 'None open'
      ELSE format('%s open request(s)', v_pending_corrections)
    END,
    'href', '/admin/inbox?tab=corrections'
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'driver_vouchers',
    'label', 'No driver-assigned vouchers uncollected',
    'ok', v_driver_vouchers = 0,
    'detail', CASE
      WHEN v_driver_vouchers = 0 THEN 'None assigned to driver'
      ELSE format('%s voucher(s) (SAR %s) — collect or move to Office Collects', v_driver_vouchers, to_char(v_driver_vouchers_amount, 'FM999,999,990.##'))
    END,
    'href', '/admin/vouchers'
  );

  v_eligible := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_checks) c WHERE (c ->> 'ok') = 'false'
  );

  RETURN jsonb_build_object(
    'eligible', v_eligible,
    'mode', CASE WHEN v_has_history THEN 'archive' ELSE 'hard' END,
    'has_history', v_has_history,
    'balance', v_balance,
    'entity', jsonb_build_object(
      'id', v_driver.id,
      'name', v_driver.name,
      'code', v_driver.driver_code,
      'status', v_driver.status,
      'vehicle_label', v_vehicle_label
    ),
    'checks', v_checks
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_driver_delete_eligibility(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_driver_delete_eligibility(uuid) TO authenticated;

-- 5. Execute safe driver delete (hard delete if 0 financial history, archive if history exists)
CREATE OR REPLACE FUNCTION public.delete_driver_safe(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_driver public.drivers%ROWTYPE;
  v_check jsonb;
  v_today date := public.app_today();
  v_mode text;
  v_blockers text;
BEGIN
  PERFORM public._require_admin();

  SELECT * INTO v_driver FROM public.drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND OR v_driver.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Driver not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  v_check := public.check_driver_delete_eligibility(p_driver_id);
  IF coalesce((v_check ->> 'eligible')::boolean, false) IS NOT TRUE THEN
    SELECT string_agg(format('%s (%s)', c ->> 'label', c ->> 'detail'), '; ')
    INTO v_blockers
    FROM jsonb_array_elements(v_check -> 'checks') c
    WHERE (c ->> 'ok') = 'false';

    RAISE EXCEPTION 'Cannot delete driver until dues are clear: %', coalesce(v_blockers, 'unsettled items')
      USING ERRCODE = '55000';
  END IF;

  v_mode := v_check ->> 'mode';

  -- Unassign current vehicle cleanly and close open compensation/employment spans
  IF v_driver.vehicle_id IS NOT NULL THEN
    UPDATE public.driver_compensation
    SET effective_to = coalesce(effective_to, v_today + 1),
        updated_at = now()
    WHERE driver_id = p_driver_id
      AND vehicle_id = v_driver.vehicle_id
      AND (effective_to IS NULL OR effective_to > v_today + 1);

    PERFORM set_config('app.assignment_date', v_today::text, true);
    UPDATE public.drivers
    SET vehicle_id = NULL,
        updated_at = now()
    WHERE id = p_driver_id;
  END IF;

  IF v_mode = 'hard' THEN
    INSERT INTO public.audit_log (table_name, record_id, action, old_values, new_values, changed_by)
    VALUES ('drivers', p_driver_id, 'DELETE', to_jsonb(v_driver), NULL, auth.uid());

    DELETE FROM public.driver_clearances WHERE driver_id = p_driver_id;
    DELETE FROM public.driver_compensation WHERE driver_id = p_driver_id;
    DELETE FROM public.correction_requests WHERE driver_id = p_driver_id;
    DELETE FROM public.driver_vehicle_assignments WHERE driver_id = p_driver_id;
    DELETE FROM public.driver_employment_periods WHERE driver_id = p_driver_id;
    DELETE FROM public.daily_summary WHERE driver_id = p_driver_id;
    DELETE FROM public.drivers WHERE id = p_driver_id;
  ELSE
    UPDATE public.driver_employment_periods
    SET last_working_day = coalesce(last_working_day, v_today),
        left_on = coalesce(left_on, v_today),
        leave_reason = coalesce(leave_reason, 'Deleted by admin (dues clear)')
    WHERE driver_id = p_driver_id AND left_on IS NULL;

    UPDATE public.driver_compensation
    SET effective_to = coalesce(effective_to, v_today + 1),
        updated_at = now()
    WHERE driver_id = p_driver_id
      AND (effective_to IS NULL OR effective_to > v_today + 1);

    UPDATE public.drivers
    SET deleted_at = now(),
        deleted_by = auth.uid(),
        status = 'Left',
        vehicle_id = NULL,
        linked_auth_id = NULL,
        updated_at = now()
    WHERE id = p_driver_id;

    INSERT INTO public.audit_log (table_name, record_id, action, old_values, new_values, changed_by)
    VALUES (
      'drivers',
      p_driver_id,
      'DELETE',
      to_jsonb(v_driver),
      jsonb_build_object('deleted_at', now(), 'mode', 'archive', 'status', 'Left'),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'mode', v_mode,
    'driver_id', p_driver_id,
    'linked_auth_id', v_driver.linked_auth_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_driver_safe(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_driver_safe(uuid) TO authenticated;

-- 6. Vehicle pre-delete clearance check
CREATE OR REPLACE FUNCTION public.check_vehicle_delete_eligibility(p_vehicle_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vehicle public.vehicles%ROWTYPE;
  v_assigned_driver text;
  v_submitted_handovers integer := 0;
  v_submitted_amount numeric(12,2) := 0;
  v_unreviewed_expenses integer := 0;
  v_open_vouchers integer := 0;
  v_open_vouchers_amount numeric(12,2) := 0;
  v_draft_payouts integer := 0;
  v_has_history boolean := false;
  v_checks jsonb := '[]'::jsonb;
  v_eligible boolean := true;
BEGIN
  PERFORM public._require_admin();

  SELECT * INTO v_vehicle FROM public.vehicles WHERE id = p_vehicle_id;
  IF NOT FOUND OR v_vehicle.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Vehicle not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  SELECT name INTO v_assigned_driver
  FROM public.drivers
  WHERE vehicle_id = p_vehicle_id AND deleted_at IS NULL
  LIMIT 1;

  SELECT count(*)::integer, coalesce(sum(amount), 0)
  INTO v_submitted_handovers, v_submitted_amount
  FROM public.cash_handovers
  WHERE vehicle_id = p_vehicle_id AND status = 'submitted';

  SELECT count(*)::integer
  INTO v_unreviewed_expenses
  FROM public.expenses
  WHERE (vehicle_id = p_vehicle_id OR charged_vehicle_id = p_vehicle_id)
    AND review_status = 'unreviewed'
    AND allocation <> 'Vehicle';

  SELECT count(*)::integer, coalesce(sum(amount), 0)
  INTO v_open_vouchers, v_open_vouchers_amount
  FROM public.rides
  WHERE vehicle_id = p_vehicle_id
    AND payment_method = 'Voucher'
    AND payment_status = 'Outstanding';

  SELECT count(*)::integer
  INTO v_draft_payouts
  FROM public.salary_calculations
  WHERE vehicle_id = p_vehicle_id AND status = 'draft';

  v_has_history := (
    EXISTS (SELECT 1 FROM public.rides WHERE vehicle_id = p_vehicle_id)
    OR EXISTS (SELECT 1 FROM public.expenses WHERE vehicle_id = p_vehicle_id OR charged_vehicle_id = p_vehicle_id)
    OR EXISTS (SELECT 1 FROM public.salary_calculations WHERE vehicle_id = p_vehicle_id)
    OR EXISTS (SELECT 1 FROM public.salary_adjustments WHERE vehicle_id = p_vehicle_id)
    OR EXISTS (SELECT 1 FROM public.cash_handovers WHERE vehicle_id = p_vehicle_id)
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'assigned_driver',
    'label', 'No active driver assigned',
    'ok', v_assigned_driver IS NULL,
    'detail', CASE
      WHEN v_assigned_driver IS NULL THEN 'Unassigned'
      ELSE format('Currently assigned to %s — unassign first', v_assigned_driver)
    END,
    'href', format('/admin/vehicles/%s', p_vehicle_id)
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'handovers',
    'label', 'No cash handovers waiting review',
    'ok', v_submitted_handovers = 0,
    'detail', CASE
      WHEN v_submitted_handovers = 0 THEN 'None waiting'
      ELSE format('%s waiting (SAR %s)', v_submitted_handovers, to_char(v_submitted_amount, 'FM999,999,990.##'))
    END,
    'href', '/admin/inbox?tab=handovers'
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'expenses',
    'label', 'No unreviewed expenses on this vehicle',
    'ok', v_unreviewed_expenses = 0,
    'detail', CASE
      WHEN v_unreviewed_expenses = 0 THEN 'All reviewed'
      ELSE format('%s awaiting review', v_unreviewed_expenses)
    END,
    'href', '/admin/inbox?tab=expenses'
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'vouchers',
    'label', 'No uncollected vouchers',
    'ok', v_open_vouchers = 0,
    'detail', CASE
      WHEN v_open_vouchers = 0 THEN 'None open'
      ELSE format('%s open (SAR %s) — mark collected in Vouchers', v_open_vouchers, to_char(v_open_vouchers_amount, 'FM999,999,990.##'))
    END,
    'href', '/admin/vouchers'
  );

  v_checks := v_checks || jsonb_build_object(
    'key', 'payouts',
    'label', 'No draft payouts awaiting finalization',
    'ok', v_draft_payouts = 0,
    'detail', CASE
      WHEN v_draft_payouts = 0 THEN 'None open'
      ELSE format('%s draft payout(s)', v_draft_payouts)
    END,
    'href', '/admin/month-end'
  );

  v_eligible := NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_checks) c WHERE (c ->> 'ok') = 'false'
  );

  RETURN jsonb_build_object(
    'eligible', v_eligible,
    'mode', CASE WHEN v_has_history THEN 'archive' ELSE 'hard' END,
    'has_history', v_has_history,
    'entity', jsonb_build_object(
      'id', v_vehicle.id,
      'name', format('%s %s', v_vehicle.make, v_vehicle.model),
      'code', v_vehicle.plate_number,
      'status', v_vehicle.status
    ),
    'checks', v_checks
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_vehicle_delete_eligibility(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_vehicle_delete_eligibility(uuid) TO authenticated;

-- 7. Execute safe vehicle delete (hard delete if 0 financial history, archive if history exists)
CREATE OR REPLACE FUNCTION public.delete_vehicle_safe(p_vehicle_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vehicle public.vehicles%ROWTYPE;
  v_check jsonb;
  v_mode text;
  v_blockers text;
BEGIN
  PERFORM public._require_admin();

  SELECT * INTO v_vehicle FROM public.vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND OR v_vehicle.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Vehicle not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  v_check := public.check_vehicle_delete_eligibility(p_vehicle_id);
  IF coalesce((v_check ->> 'eligible')::boolean, false) IS NOT TRUE THEN
    SELECT string_agg(format('%s (%s)', c ->> 'label', c ->> 'detail'), '; ')
    INTO v_blockers
    FROM jsonb_array_elements(v_check -> 'checks') c
    WHERE (c ->> 'ok') = 'false';

    RAISE EXCEPTION 'Cannot delete vehicle until all accounts are clear: %', coalesce(v_blockers, 'unsettled items')
      USING ERRCODE = '55000';
  END IF;

  v_mode := v_check ->> 'mode';

  IF v_mode = 'hard' THEN
    INSERT INTO public.audit_log (table_name, record_id, action, old_values, new_values, changed_by)
    VALUES ('vehicles', p_vehicle_id, 'DELETE', to_jsonb(v_vehicle), NULL, auth.uid());

    UPDATE public.driver_compensation SET vehicle_id = NULL WHERE vehicle_id = p_vehicle_id;
    DELETE FROM public.driver_vehicle_assignments WHERE vehicle_id = p_vehicle_id;
    DELETE FROM public.daily_summary WHERE vehicle_id = p_vehicle_id;
    DELETE FROM public.vehicles WHERE id = p_vehicle_id;
  ELSE
    UPDATE public.vehicles
    SET deleted_at = now(),
        deleted_by = auth.uid(),
        status = 'Inactive',
        updated_at = now()
    WHERE id = p_vehicle_id;

    INSERT INTO public.audit_log (table_name, record_id, action, old_values, new_values, changed_by)
    VALUES (
      'vehicles',
      p_vehicle_id,
      'DELETE',
      to_jsonb(v_vehicle),
      jsonb_build_object('deleted_at', now(), 'mode', 'archive', 'status', 'Inactive'),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'mode', v_mode,
    'vehicle_id', p_vehicle_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_vehicle_safe(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_vehicle_safe(uuid) TO authenticated;
