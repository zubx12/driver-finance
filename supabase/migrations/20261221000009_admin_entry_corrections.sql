-- =============================================================================
-- Migration: Direct Admin Ride & Expense Corrections + "Edited by Admin" Audit
-- Allows admins to correct rides (amount, date, method, payer, ref, route, notes)
-- and expenses (amount, date, category, description, paid_by, method) while:
--   * preserving original_amount + admin_edited_at + admin_edit_reason for prints
--   * updating daily_summary & audit_log via existing database triggers
--   * respecting finalized payout & closed settlement locks via salary_adjustments
-- =============================================================================

-- 1. Admin edit audit metadata on rides and expenses
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS admin_edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_edited_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS admin_edit_reason text,
  ADD COLUMN IF NOT EXISTS original_amount numeric(10,2);

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS admin_edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_edited_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS admin_edit_reason text,
  ADD COLUMN IF NOT EXISTS original_amount numeric(10,2);

-- 2. RPC: Admin edits a ride
CREATE OR REPLACE FUNCTION public.admin_edit_ride(
  p_ride_id uuid,
  p_amount numeric,
  p_ride_date date,
  p_payment_method text,
  p_payer_name text DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_route text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ride public.rides%ROWTYPE;
  v_new_amt numeric(10,2) := round(coalesce(p_amount, 0), 2);
  v_clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_clean_payer text := nullif(regexp_replace(trim(coalesce(p_payer_name, '')), '\s+', ' ', 'g'), '');
  v_clean_ref text := nullif(trim(coalesce(p_reference, '')), '');
  v_clean_route text := nullif(trim(coalesce(p_route, '')), '');
  v_clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_finalized boolean := false;
  v_settled boolean := false;
  v_delta numeric(12,2);
  v_next_payer_id uuid;
  v_next_status text;
  v_adj_id uuid;
BEGIN
  PERFORM public._require_admin();

  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Provide a reason for this correction' USING ERRCODE = '22023';
  END IF;
  IF v_new_amt <= 0 THEN
    RAISE EXCEPTION 'Ride amount must be greater than zero' USING ERRCODE = '22023';
  END IF;
  IF p_ride_date IS NULL OR p_ride_date > public.app_today() THEN
    RAISE EXCEPTION 'Ride date cannot be in the future' USING ERRCODE = '23514';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Cash', 'Voucher') THEN
    RAISE EXCEPTION 'Payment method must be Cash or Voucher' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ride FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ride not found' USING ERRCODE = 'P0002';
  END IF;

  v_finalized := v_ride.vehicle_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.salary_calculations sc
    WHERE sc.vehicle_id = v_ride.vehicle_id
      AND sc.status = 'finalized'
      AND (v_ride.ride_date BETWEEN sc.period_start AND sc.period_end
           OR p_ride_date BETWEEN sc.period_start AND sc.period_end)
  );

  v_settled := EXISTS (
    SELECT 1 FROM public.driver_settlements ds
    WHERE ds.driver_id = v_ride.driver_id
      AND ds.period_start IN (
        date_trunc('month', v_ride.ride_date::timestamp)::date,
        date_trunc('month', p_ride_date::timestamp)::date
      )
  );

  IF NOT v_finalized AND NOT v_settled THEN
    IF p_payment_method = 'Cash' THEN
      v_next_payer_id := NULL;
      v_clean_payer := NULL;
      v_clean_ref := NULL;
      v_next_status := 'Received';
    ELSE
      IF v_clean_payer IS DISTINCT FROM v_ride.payer_name THEN
        v_next_payer_id := NULL; -- Let rides_a_resolve_payer trigger look up or create payer
      ELSE
        v_next_payer_id := v_ride.payer_id;
      END IF;
      v_next_status := CASE
        WHEN v_ride.payment_method = 'Voucher' AND v_ride.payment_status = 'Collected' THEN 'Collected'
        ELSE 'Outstanding'
      END;
    END IF;

    UPDATE public.rides
    SET amount = v_new_amt,
        ride_date = p_ride_date,
        payment_method = p_payment_method,
        payment_status = v_next_status,
        payer_id = v_next_payer_id,
        payer_name = v_clean_payer,
        reference = v_clean_ref,
        route = v_clean_route,
        notes = v_clean_notes,
        collected_by_name = CASE WHEN p_payment_method = 'Cash' THEN NULL ELSE collected_by_name END,
        collected_by_role = CASE WHEN p_payment_method = 'Cash' THEN NULL ELSE collected_by_role END,
        collected_at = CASE WHEN p_payment_method = 'Cash' THEN NULL ELSE collected_at END,
        original_amount = CASE
          WHEN v_new_amt IS DISTINCT FROM v_ride.amount THEN coalesce(v_ride.original_amount, v_ride.amount)
          ELSE v_ride.original_amount
        END,
        admin_edited_at = now(),
        admin_edited_by = auth.uid(),
        admin_edit_reason = v_clean_reason,
        updated_at = now()
    WHERE id = p_ride_id;

    RETURN jsonb_build_object(
      'mode', 'edited',
      'delta', round(v_new_amt - v_ride.amount, 2),
      'driver_id', v_ride.driver_id,
      'old_amount', v_ride.amount,
      'new_amount', v_new_amt,
      'date', p_ride_date
    );
  END IF;

  -- Locked month handling: do not mutate historical finalized/settled figures silently.
  IF p_ride_date IS DISTINCT FROM v_ride.ride_date OR p_payment_method IS DISTINCT FROM v_ride.payment_method THEN
    RAISE EXCEPTION 'This ride is in a finalized or settled month. Reopen settlement first to change its date or payment method.'
      USING ERRCODE = '22023';
  END IF;

  v_delta := round(v_new_amt - v_ride.amount, 2);
  IF v_delta <> 0 THEN
    IF v_ride.vehicle_id IS NULL THEN
      RAISE EXCEPTION 'Cannot post forward adjustment for a ride without a vehicle' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.salary_adjustments (
      vehicle_id, period_start, amount, reason, source_type, source_id,
      original_values, corrected_values, created_by
    ) VALUES (
      v_ride.vehicle_id,
      date_trunc('month', public.app_today()::timestamp)::date,
      v_delta,
      format('Admin correction of ride dated %s: SAR %s -> SAR %s (%s)', v_ride.ride_date, v_ride.amount, v_new_amt, v_clean_reason),
      'ride',
      v_ride.id,
      jsonb_build_object('amount', v_ride.amount, 'date', v_ride.ride_date),
      jsonb_build_object('amount', v_new_amt, 'date', p_ride_date),
      auth.uid()
    )
    RETURNING id INTO v_adj_id;
  END IF;

  -- Update non-financial descriptive fields and stamp admin edit metadata cleanly
  UPDATE public.rides
  SET route = v_clean_route,
      notes = v_clean_notes,
      reference = CASE WHEN v_ride.payment_method = 'Voucher' THEN v_clean_ref ELSE reference END,
      admin_edited_at = now(),
      admin_edited_by = auth.uid(),
      admin_edit_reason = v_clean_reason,
      updated_at = now()
  WHERE id = p_ride_id;

  RETURN jsonb_build_object(
    'mode', CASE WHEN v_delta <> 0 THEN 'adjusted' ELSE 'edited' END,
    'delta', v_delta,
    'adjustment_id', v_adj_id,
    'driver_id', v_ride.driver_id,
    'old_amount', v_ride.amount,
    'new_amount', v_new_amt,
    'date', v_ride.ride_date
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_edit_ride(uuid, numeric, date, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_ride(uuid, numeric, date, text, text, text, text, text, text) TO authenticated;

-- 3. RPC: Admin edits an expense
CREATE OR REPLACE FUNCTION public.admin_edit_expense(
  p_expense_id uuid,
  p_amount numeric,
  p_expense_date date,
  p_category text,
  p_description text DEFAULT NULL,
  p_paid_by text DEFAULT NULL,
  p_payment_method text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_exp public.expenses%ROWTYPE;
  v_new_amt numeric(10,2) := round(coalesce(p_amount, 0), 2);
  v_clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_clean_cat text := nullif(trim(coalesce(p_category, '')), '');
  v_clean_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_paid_by text := coalesce(nullif(trim(coalesce(p_paid_by, '')), ''), 'driver');
  v_method text := coalesce(nullif(trim(coalesce(p_payment_method, '')), ''), 'Cash');
  v_veh uuid;
  v_finalized boolean := false;
  v_settled boolean := false;
  v_delta numeric(12,2);
  v_adj_id uuid;
BEGIN
  PERFORM public._require_admin();

  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Provide a reason for this correction' USING ERRCODE = '22023';
  END IF;
  IF v_new_amt <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero' USING ERRCODE = '22023';
  END IF;
  IF p_expense_date IS NULL OR p_expense_date > public.app_today() THEN
    RAISE EXCEPTION 'Expense date cannot be in the future' USING ERRCODE = '23514';
  END IF;
  IF v_clean_cat IS NULL THEN
    RAISE EXCEPTION 'Expense category is required' USING ERRCODE = '22023';
  END IF;
  IF v_paid_by NOT IN ('driver', 'company', 'office') THEN
    RAISE EXCEPTION 'Paid by must be driver, company, or office' USING ERRCODE = '22023';
  END IF;
  IF v_method NOT IN ('Cash', 'Card', 'Transfer') THEN
    RAISE EXCEPTION 'Payment method must be Cash, Card, or Transfer' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_exp FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found' USING ERRCODE = 'P0002';
  END IF;

  v_veh := coalesce(v_exp.vehicle_id, v_exp.charged_vehicle_id);

  v_finalized := v_veh IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.salary_calculations sc
    WHERE sc.vehicle_id = v_veh
      AND sc.status = 'finalized'
      AND (v_exp.expense_date BETWEEN sc.period_start AND sc.period_end
           OR p_expense_date BETWEEN sc.period_start AND sc.period_end)
  );

  v_settled := v_exp.driver_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.driver_settlements ds
    WHERE ds.driver_id = v_exp.driver_id
      AND ds.period_start IN (
        date_trunc('month', v_exp.expense_date::timestamp)::date,
        date_trunc('month', p_expense_date::timestamp)::date
      )
  );

  IF NOT v_finalized AND NOT v_settled THEN
    UPDATE public.expenses
    SET amount = v_new_amt,
        expense_date = p_expense_date,
        category = v_clean_cat,
        description = v_clean_desc,
        paid_by = v_paid_by,
        payment_method = v_method,
        original_amount = CASE
          WHEN v_new_amt IS DISTINCT FROM v_exp.amount THEN coalesce(v_exp.original_amount, v_exp.amount)
          ELSE v_exp.original_amount
        END,
        admin_edited_at = now(),
        admin_edited_by = auth.uid(),
        admin_edit_reason = v_clean_reason,
        updated_at = now()
    WHERE id = p_expense_id;

    RETURN jsonb_build_object(
      'mode', 'edited',
      'delta', round(v_new_amt - v_exp.amount, 2),
      'driver_id', v_exp.driver_id,
      'old_amount', v_exp.amount,
      'new_amount', v_new_amt,
      'date', p_expense_date
    );
  END IF;

  IF p_expense_date IS DISTINCT FROM v_exp.expense_date
     OR v_paid_by IS DISTINCT FROM v_exp.paid_by
     OR v_method IS DISTINCT FROM v_exp.payment_method THEN
    RAISE EXCEPTION 'This expense is in a finalized or settled month. Reopen settlement first to change date, payer, or method.'
      USING ERRCODE = '22023';
  END IF;

  -- Higher expense lowers net revenue; lower expense raises net revenue.
  v_delta := round(v_exp.amount - v_new_amt, 2);
  IF v_delta <> 0 THEN
    IF v_veh IS NULL THEN
      RAISE EXCEPTION 'Cannot post forward adjustment for an unallocated expense in a closed month' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.salary_adjustments (
      vehicle_id, period_start, amount, reason, source_type, source_id,
      original_values, corrected_values, created_by
    ) VALUES (
      v_veh,
      date_trunc('month', public.app_today()::timestamp)::date,
      v_delta,
      format('Admin correction of expense dated %s: SAR %s -> SAR %s (%s)', v_exp.expense_date, v_exp.amount, v_new_amt, v_clean_reason),
      'expense',
      v_exp.id,
      jsonb_build_object('amount', v_exp.amount, 'date', v_exp.expense_date),
      jsonb_build_object('amount', v_new_amt, 'date', p_expense_date),
      auth.uid()
    )
    RETURNING id INTO v_adj_id;
  END IF;

  UPDATE public.expenses
  SET category = v_clean_cat,
      description = v_clean_desc,
      admin_edited_at = now(),
      admin_edited_by = auth.uid(),
      admin_edit_reason = v_clean_reason,
      updated_at = now()
  WHERE id = p_expense_id;

  RETURN jsonb_build_object(
    'mode', CASE WHEN v_delta <> 0 THEN 'adjusted' ELSE 'edited' END,
    'delta', round(v_new_amt - v_exp.amount, 2),
    'adjustment_id', v_adj_id,
    'driver_id', v_exp.driver_id,
    'old_amount', v_exp.amount,
    'new_amount', v_new_amt,
    'date', v_exp.expense_date
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_edit_expense(uuid, numeric, date, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_expense(uuid, numeric, date, text, text, text, text, text) TO authenticated;

-- 4. Surface original_amount, admin_edited_at, admin_edit_reason across ledger & report RPCs
CREATE OR REPLACE FUNCTION public.get_driver_range_records(
  p_driver_id uuid,
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rides jsonb;
  v_expenses jsonb;
  v_rides_count integer;
  v_cash_rides integer;
  v_voucher_rides integer;
  v_total_revenue numeric(12,2);
  v_cash_revenue numeric(12,2);
  v_voucher_revenue numeric(12,2);
  v_other_revenue numeric(12,2);
  v_vouchers_outstanding numeric(12,2);
  v_expenses_total numeric(12,2);
  v_expenses_driver numeric(12,2);
  v_handovers_confirmed numeric(12,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'Invalid date range: start date must be on or before end date.' USING ERRCODE = '22023';
  END IF;
  IF (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'Date range cannot exceed 366 days.' USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE r.payment_method = 'Cash')::integer,
    count(*) FILTER (WHERE r.payment_method = 'Voucher')::integer,
    coalesce(sum(r.amount), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Cash'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method NOT IN ('Cash', 'Voucher')), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher' AND r.payment_status = 'Outstanding'), 0)
  INTO
    v_rides_count, v_cash_rides, v_voucher_rides,
    v_total_revenue, v_cash_revenue, v_voucher_revenue, v_other_revenue, v_vouchers_outstanding
  FROM public.rides r
  WHERE r.driver_id = p_driver_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT
    coalesce(sum(e.amount), 0),
    coalesce(sum(e.amount) FILTER (WHERE e.paid_by = 'driver'), 0)
  INTO v_expenses_total, v_expenses_driver
  FROM public.expenses e
  WHERE e.driver_id = p_driver_id
    AND e.expense_date BETWEEN p_start AND p_end;

  SELECT coalesce(sum(h.amount), 0)
  INTO v_handovers_confirmed
  FROM public.cash_handovers h
  WHERE h.driver_id = p_driver_id
    AND h.status = 'confirmed'
    AND h.handover_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'ride_date', r.ride_date,
      'amount', r.amount,
      'payment_method', r.payment_method,
      'payment_status', r.payment_status,
      'payer_name', coalesce(p.name, nullif(trim(r.payer_name), '')),
      'vehicle_plate', v.plate_number,
      'reference', r.reference,
      'route', r.route,
      'notes', r.notes,
      'original_amount', r.original_amount,
      'admin_edited_at', r.admin_edited_at,
      'admin_edit_reason', r.admin_edit_reason
    )
    ORDER BY r.ride_date DESC, r.created_at DESC
  ), '[]'::jsonb)
  INTO v_rides
  FROM public.rides r
  LEFT JOIN public.payers p ON p.id = r.payer_id
  LEFT JOIN public.vehicles v ON v.id = r.vehicle_id
  WHERE r.driver_id = p_driver_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'expense_date', e.expense_date,
      'amount', e.amount,
      'category', e.category,
      'payment_method', e.payment_method,
      'paid_by', e.paid_by,
      'allocation', e.allocation,
      'vehicle_plate', v.plate_number,
      'description', e.description,
      'receipt_image_url', e.receipt_image_url,
      'original_amount', e.original_amount,
      'admin_edited_at', e.admin_edited_at,
      'admin_edit_reason', e.admin_edit_reason
    )
    ORDER BY e.expense_date DESC, e.created_at DESC
  ), '[]'::jsonb)
  INTO v_expenses
  FROM public.expenses e
  LEFT JOIN public.vehicles v ON v.id = e.vehicle_id
  WHERE e.driver_id = p_driver_id
    AND e.expense_date BETWEEN p_start AND p_end;

  RETURN jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'summary', jsonb_build_object(
      'rides_count', v_rides_count,
      'cash_rides', v_cash_rides,
      'voucher_rides', v_voucher_rides,
      'total_revenue', v_total_revenue,
      'cash_revenue', v_cash_revenue,
      'voucher_revenue', v_voucher_revenue,
      'other_revenue', v_other_revenue,
      'vouchers_outstanding', v_vouchers_outstanding,
      'expenses_total', v_expenses_total,
      'expenses_paid_by_driver', v_expenses_driver,
      'handovers_confirmed', v_handovers_confirmed
    ),
    'rides', v_rides,
    'expenses', v_expenses
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_vehicle_range_records(
  p_vehicle_id uuid,
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vehicle jsonb;
  v_rides jsonb;
  v_expenses jsonb;
  v_rides_count integer;
  v_cash_rides integer;
  v_voucher_rides integer;
  v_total_revenue numeric(12,2);
  v_cash_revenue numeric(12,2);
  v_voucher_revenue numeric(12,2);
  v_other_revenue numeric(12,2);
  v_vouchers_outstanding numeric(12,2);
  v_expenses_total numeric(12,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'Invalid date range: start date must be on or before end date.' USING ERRCODE = '22023';
  END IF;
  IF (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'Date range cannot exceed 366 days.' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'id', v.id,
    'make', v.make,
    'model', v.model,
    'year', v.year,
    'plate_number', v.plate_number,
    'status', v.status
  )
  INTO v_vehicle
  FROM public.vehicles v
  WHERE v.id = p_vehicle_id;

  IF v_vehicle IS NULL THEN
    RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE r.payment_method = 'Cash')::integer,
    count(*) FILTER (WHERE r.payment_method = 'Voucher')::integer,
    coalesce(sum(r.amount), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Cash'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method NOT IN ('Cash', 'Voucher')), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher' AND r.payment_status = 'Outstanding'), 0)
  INTO
    v_rides_count, v_cash_rides, v_voucher_rides,
    v_total_revenue, v_cash_revenue, v_voucher_revenue, v_other_revenue, v_vouchers_outstanding
  FROM public.rides r
  WHERE r.vehicle_id = p_vehicle_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(sum(e.amount), 0)
  INTO v_expenses_total
  FROM public.expenses e
  WHERE (
    e.vehicle_id = p_vehicle_id
    OR (e.review_status = 'charged' AND e.charged_vehicle_id = p_vehicle_id)
  )
    AND e.expense_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'ride_date', r.ride_date,
      'amount', r.amount,
      'payment_method', r.payment_method,
      'payment_status', r.payment_status,
      'payer_name', coalesce(p.name, nullif(trim(r.payer_name), '')),
      'driver_name', d.name,
      'driver_code', d.driver_code,
      'reference', r.reference,
      'route', r.route,
      'notes', r.notes,
      'original_amount', r.original_amount,
      'admin_edited_at', r.admin_edited_at,
      'admin_edit_reason', r.admin_edit_reason
    )
    ORDER BY r.ride_date DESC, r.created_at DESC
  ), '[]'::jsonb)
  INTO v_rides
  FROM public.rides r
  LEFT JOIN public.payers p ON p.id = r.payer_id
  LEFT JOIN public.drivers d ON d.id = r.driver_id
  WHERE r.vehicle_id = p_vehicle_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'expense_date', e.expense_date,
      'amount', e.amount,
      'category', e.category,
      'payment_method', e.payment_method,
      'paid_by', e.paid_by,
      'allocation', e.allocation,
      'driver_name', d.name,
      'description', e.description,
      'receipt_image_url', e.receipt_image_url,
      'original_amount', e.original_amount,
      'admin_edited_at', e.admin_edited_at,
      'admin_edit_reason', e.admin_edit_reason
    )
    ORDER BY e.expense_date DESC, e.created_at DESC
  ), '[]'::jsonb)
  INTO v_expenses
  FROM public.expenses e
  LEFT JOIN public.drivers d ON d.id = e.driver_id
  WHERE (
    e.vehicle_id = p_vehicle_id
    OR (e.review_status = 'charged' AND e.charged_vehicle_id = p_vehicle_id)
  )
    AND e.expense_date BETWEEN p_start AND p_end;

  RETURN jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'vehicle', v_vehicle,
    'summary', jsonb_build_object(
      'rides_count', v_rides_count,
      'cash_rides', v_cash_rides,
      'voucher_rides', v_voucher_rides,
      'total_revenue', v_total_revenue,
      'cash_revenue', v_cash_revenue,
      'voucher_revenue', v_voucher_revenue,
      'other_revenue', v_other_revenue,
      'vouchers_outstanding', v_vouchers_outstanding,
      'expenses_total', v_expenses_total,
      'net_revenue', v_total_revenue - v_expenses_total
    ),
    'rides', v_rides,
    'expenses', v_expenses
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_vehicle_month_report(p_vehicle_id uuid, p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_end date := (date_trunc('month', p_month::timestamp) + interval '1 month - 1 day')::date;
  v_vehicle jsonb;
  v_calc salary_calculations%ROWTYPE;
  v_live jsonb;
  v_payout jsonb;
  v_driver_pay jsonb;
BEGIN
  PERFORM public._require_admin();

  SELECT jsonb_build_object('id', id, 'plate_number', plate_number, 'make', make, 'model', model, 'year', year)
    INTO v_vehicle FROM vehicles WHERE id = p_vehicle_id;
  IF v_vehicle IS NULL THEN
    RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_calc FROM salary_calculations WHERE vehicle_id = p_vehicle_id AND period_start = v_start;

  IF v_calc.id IS NOT NULL AND v_calc.status = 'finalized' THEN
    v_payout := jsonb_build_object(
      'calculation_id', v_calc.id,
      'status', v_calc.status,
      'total_revenue', v_calc.total_revenue,
      'total_expenses', v_calc.total_expenses,
      'company_expenses', v_calc.company_expenses,
      'charged_expenses', v_calc.charged_expenses,
      'adjustments_total', v_calc.adjustments_total,
      'driver_pay_total', v_calc.driver_pay_total,
      'net_revenue', v_calc.net_revenue,
      'loss_brought_forward', v_calc.loss_brought_forward,
      'loss_carried_forward', v_calc.loss_carried_forward,
      'company_net', greatest(v_calc.net_revenue - v_calc.driver_pay_total - v_calc.loss_brought_forward, 0),
      'admin_notes', v_calc.admin_notes,
      'calculated_at', v_calc.calculated_at,
      'finalized_at', v_calc.finalized_at
    );

    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'driver', d.name,
      'type', dp.compensation_type,
      'commission_percentage', dp.commission_percentage,
      'fixed_salary_amount', dp.fixed_salary_amount,
      'bonus_rate', dp.bonus_rate,
      'days_applied', dp.days_applied,
      'base_net', dp.base_net,
      'commission_amount', dp.commission_amount,
      'salary_amount', dp.salary_amount,
      'bonus_amount', dp.bonus_amount,
      'amount', dp.driver_pay_amount) ORDER BY d.name), '[]'::jsonb)
      INTO v_driver_pay
    FROM driver_pay_calculations dp
    JOIN drivers d ON d.id = dp.driver_id
    WHERE dp.calculation_id = v_calc.id;
  ELSE
    v_live := public._salary_compute(p_vehicle_id, v_start);

    v_payout := jsonb_build_object(
      'calculation_id', v_calc.id,
      'status', coalesce(v_calc.status, 'live'),
      'total_revenue', (v_live ->> 'total_revenue')::numeric,
      'total_expenses', (v_live ->> 'total_expenses')::numeric,
      'company_expenses', (v_live ->> 'company_expenses')::numeric,
      'charged_expenses', (v_live ->> 'charged_expenses')::numeric,
      'adjustments_total', (v_live ->> 'adjustments_total')::numeric,
      'driver_pay_total', (v_live ->> 'driver_pay_total')::numeric,
      'net_revenue', (v_live ->> 'net_revenue')::numeric,
      'loss_brought_forward', (v_live ->> 'loss_brought_forward')::numeric,
      'loss_carried_forward', (v_live ->> 'loss_carried_forward')::numeric,
      'company_net', (v_live ->> 'company_net')::numeric,
      'admin_notes', v_calc.admin_notes,
      'calculated_at', now(),
      'finalized_at', NULL
    );

    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'driver', d.name,
      'type', dp.compensation_type,
      'commission_percentage', dp.commission_percentage,
      'fixed_salary_amount', dp.fixed_salary_amount,
      'bonus_rate', dp.bonus_rate,
      'days_applied', dp.days_applied,
      'base_net', dp.base_net,
      'commission_amount', dp.commission_amount,
      'salary_amount', dp.salary_amount,
      'bonus_amount', dp.bonus_amount,
      'amount', dp.driver_pay_amount) ORDER BY d.name), '[]'::jsonb)
      INTO v_driver_pay
    FROM jsonb_to_recordset(coalesce(v_live -> 'driver_pay', '[]'::jsonb)) AS dp(
      driver_id uuid,
      driver_compensation_id uuid,
      compensation_type text,
      commission_percentage numeric,
      fixed_salary_amount numeric,
      bonus_rate numeric,
      days_applied int,
      base_net numeric,
      commission_amount numeric,
      salary_amount numeric,
      bonus_amount numeric,
      driver_pay_amount numeric
    )
    JOIN drivers d ON d.id = dp.driver_id;
  END IF;

  RETURN jsonb_build_object(
    'vehicle', v_vehicle,
    'period_start', v_start,
    'period_end', v_end,
    'drivers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'driver', d.name, 'from', a.assigned_from, 'to', a.assigned_to) ORDER BY a.assigned_from, d.name), '[]'::jsonb)
      FROM driver_vehicle_assignments a JOIN drivers d ON d.id = a.driver_id
      WHERE a.vehicle_id = p_vehicle_id
        AND a.assigned_from <= v_end AND (a.assigned_to IS NULL OR a.assigned_to > v_start)),
    'pay_terms', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'driver', d.name, 'type', dc.compensation_type,
        'commission_percentage', dc.commission_percentage, 'fixed_salary_amount', dc.fixed_salary_amount,
        'bonus_rate', dc.bonus_rate, 'from', dc.effective_from, 'to', dc.effective_to)
        ORDER BY dc.effective_from, d.name), '[]'::jsonb)
      FROM driver_compensation dc JOIN drivers d ON d.id = dc.driver_id
      WHERE dc.vehicle_id = p_vehicle_id
        AND dc.effective_from <= v_end AND (dc.effective_to IS NULL OR dc.effective_to > v_start)),
    'revenue_by_day', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'date', ride_date, 'rides', n, 'cash', cash, 'vouchers', vouchers, 'other', other, 'total', total)
        ORDER BY ride_date), '[]'::jsonb)
      FROM (
        SELECT ride_date, count(*) AS n,
               coalesce(sum(amount) FILTER (WHERE payment_method = 'Cash'), 0) AS cash,
               coalesce(sum(amount) FILTER (WHERE payment_method = 'Voucher'), 0) AS vouchers,
               coalesce(sum(amount) FILTER (WHERE payment_method NOT IN ('Cash', 'Voucher')), 0) AS other,
               sum(amount) AS total
        FROM rides
        WHERE vehicle_id = p_vehicle_id AND ride_date BETWEEN v_start AND v_end
        GROUP BY ride_date
      ) d),
    'rides', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'ride_id', r.id,
        'date', r.ride_date,
        'created_at', r.created_at,
        'driver', d.name,
        'payment_method', r.payment_method,
        'payment_status', r.payment_status,
        'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
        'reference', r.reference,
        'route', r.route,
        'notes', r.notes,
        'amount', r.amount,
        'original_amount', r.original_amount,
        'admin_edited_at', r.admin_edited_at,
        'admin_edit_reason', r.admin_edit_reason,
        'collected_by', r.collected_by_name,
        'collected_by_role', r.collected_by_role,
        'collected_at', r.collected_at)
        ORDER BY r.ride_date, r.created_at), '[]'::jsonb)
      FROM rides r
      LEFT JOIN drivers d ON d.id = r.driver_id
      LEFT JOIN payers py ON py.id = r.payer_id
      WHERE r.vehicle_id = p_vehicle_id AND r.ride_date BETWEEN v_start AND v_end),
    'revenue_totals', (
      SELECT jsonb_build_object(
        'rides', count(*),
        'cash', coalesce(sum(amount) FILTER (WHERE payment_method = 'Cash'), 0),
        'vouchers', coalesce(sum(amount) FILTER (WHERE payment_method = 'Voucher'), 0),
        'other', coalesce(sum(amount) FILTER (WHERE payment_method NOT IN ('Cash', 'Voucher')), 0),
        'total', coalesce(sum(amount), 0),
        'vouchers_outstanding', coalesce(sum(amount) FILTER (WHERE payment_method = 'Voucher' AND payment_status = 'Outstanding'), 0),
        'vouchers_collected', coalesce(sum(amount) FILTER (WHERE payment_method = 'Voucher' AND payment_status = 'Collected'), 0))
      FROM rides
      WHERE vehicle_id = p_vehicle_id AND ride_date BETWEEN v_start AND v_end),
    'vouchers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'ride_id', r.id, 'date', r.ride_date, 'driver', d.name,
        'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
        'reference', r.reference, 'route', r.route,
        'amount', r.amount, 'status', r.payment_status,
        'original_amount', r.original_amount,
        'admin_edited_at', r.admin_edited_at,
        'admin_edit_reason', r.admin_edit_reason,
        'collected_by', r.collected_by_name, 'collected_by_role', r.collected_by_role, 'collected_at', r.collected_at)
        ORDER BY r.ride_date, r.id), '[]'::jsonb)
      FROM rides r
      LEFT JOIN drivers d ON d.id = r.driver_id
      LEFT JOIN payers py ON py.id = r.payer_id
      WHERE r.vehicle_id = p_vehicle_id AND r.payment_method = 'Voucher'
        AND r.ride_date BETWEEN v_start AND v_end),
    'expenses', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'date', e.expense_date, 'created_at', e.created_at,
        'kind', CASE WHEN e.allocation = 'Vehicle' THEN 'vehicle' ELSE 'charged' END,
        'category', e.category, 'description', e.description, 'amount', e.amount,
        'paid_by', e.paid_by, 'payment_method', e.payment_method, 'allocation', e.allocation,
        'review_status', e.review_status, 'driver', d.name, 'receipt', e.receipt_image_url,
        'original_amount', e.original_amount,
        'admin_edited_at', e.admin_edited_at,
        'admin_edit_reason', e.admin_edit_reason)
        ORDER BY e.expense_date, e.id), '[]'::jsonb)
      FROM expenses e LEFT JOIN drivers d ON d.id = e.driver_id
      WHERE e.expense_date BETWEEN v_start AND v_end
        AND ((e.allocation = 'Vehicle' AND e.vehicle_id = p_vehicle_id)
             OR (e.review_status = 'charged' AND e.charged_vehicle_id = p_vehicle_id))),
    'adjustments', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'amount', amount, 'reason', reason, 'source_type', source_type, 'created_at', created_at)
        ORDER BY created_at), '[]'::jsonb)
      FROM salary_adjustments
      WHERE vehicle_id = p_vehicle_id AND period_start = v_start),
    'payout', v_payout,
    'driver_pay', v_driver_pay
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_driver_statement(p_driver_id uuid, p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_end date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_settlement jsonb;
BEGIN
  v_settlement := public.get_driver_settlement(p_driver_id, v_start);

  RETURN jsonb_build_object(
    'settlement', v_settlement,
    'employment', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'joined_on', p.joined_on, 'last_working_day', p.last_working_day, 'left_on', p.left_on, 'leave_reason', p.leave_reason)
        ORDER BY p.joined_on), '[]'::jsonb)
      FROM driver_employment_periods p
      WHERE p.driver_id = p_driver_id AND p.joined_on < v_end
        AND (p.last_working_day IS NULL OR p.last_working_day >= v_start)),
    'assignments', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'vehicle', v.plate_number, 'from', a.assigned_from, 'to', a.assigned_to) ORDER BY a.assigned_from), '[]'::jsonb)
      FROM driver_vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id
      WHERE a.driver_id = p_driver_id
        AND a.assigned_from < v_end AND (a.assigned_to IS NULL OR a.assigned_to > v_start)),
    'cash_rides', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'date', r.ride_date, 'created_at', r.created_at,
        'vehicle', v.plate_number, 'route', r.route, 'notes', r.notes,
        'amount', r.amount,
        'original_amount', r.original_amount,
        'admin_edited_at', r.admin_edited_at,
        'admin_edit_reason', r.admin_edit_reason) ORDER BY r.ride_date, r.created_at), '[]'::jsonb)
      FROM rides r LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.driver_id = p_driver_id AND r.payment_method = 'Cash' AND r.payment_status <> 'Cancelled'
        AND r.ride_date >= v_start AND r.ride_date < v_end),
    'vouchers_collected', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'ride_date', r.ride_date, 'collected_on', (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date,
        'vehicle', v.plate_number,
        'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
        'reference', r.reference, 'route', r.route, 'notes', r.notes, 'amount', r.amount,
        'original_amount', r.original_amount,
        'admin_edited_at', r.admin_edited_at,
        'admin_edit_reason', r.admin_edit_reason)
        ORDER BY r.collected_at), '[]'::jsonb)
      FROM rides r LEFT JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN payers py ON py.id = r.payer_id
      WHERE r.driver_id = p_driver_id AND r.payment_method = 'Voucher'
        AND r.payment_status = 'Collected' AND r.collected_by_role = 'driver'
        AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date >= v_start
        AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date < v_end),
    'expenses_paid', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'date', e.expense_date, 'created_at', e.created_at,
        'vehicle', v.plate_number, 'category', e.category, 'description', e.description,
        'allocation', e.allocation, 'payment_method', e.payment_method,
        'receipt', e.receipt_image_url, 'amount', e.amount,
        'from', CASE WHEN e.payment_method = 'Cash' THEN 'cash in hand' ELSE 'own money' END,
        'original_amount', e.original_amount,
        'admin_edited_at', e.admin_edited_at,
        'admin_edit_reason', e.admin_edit_reason)
        ORDER BY e.expense_date, e.created_at), '[]'::jsonb)
      FROM expenses e LEFT JOIN vehicles v ON v.id = e.vehicle_id
      WHERE e.driver_id = p_driver_id AND e.paid_by = 'driver'
        AND e.expense_date >= v_start AND e.expense_date < v_end),
    'handovers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'date', h.handover_date, 'amount', h.amount, 'status', h.status, 'method', h.method,
        'reference', h.reference, 'admin_note', h.admin_note) ORDER BY h.handover_date, h.created_at), '[]'::jsonb)
      FROM cash_handovers h
      WHERE h.driver_id = p_driver_id AND h.handover_date >= v_start AND h.handover_date < v_end),
    'payouts', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'date', p.payout_date, 'amount', p.amount, 'payout_type', p.payout_type,
        'method', p.method, 'reference', p.reference, 'notes', p.notes,
        'driver_ack_status', p.driver_ack_status, 'driver_ack_at', p.driver_ack_at,
        'driver_ack_note', p.driver_ack_note)
        ORDER BY p.payout_date, p.created_at), '[]'::jsonb)
      FROM driver_payouts p
      WHERE p.driver_id = p_driver_id AND p.voided_at IS NULL
        AND p.payout_date >= v_start AND p.payout_date < v_end)
  );
END;
$$;
