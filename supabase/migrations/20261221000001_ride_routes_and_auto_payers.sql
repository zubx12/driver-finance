-- =============================================================================
-- Ride Routes + Auto-Resolve Driver-Added Voucher Payers
-- =============================================================================
-- Fixes two gaps between the Driver App and Admin Panel:
-- 1. When a driver types a new voucher payer on their phone, syncQueue sends
--    payer_id = NULL and payer_name = '<name>'. Previously admin RPCs and
--    /api/admin/outstanding only read payers.name via payer_id JOIN, leaving
--    those rides as "Unknown Payer" / "Other Voucher".
-- 2. public.rides had no route or notes column, so driver-entered trip routes
--    stayed local in IndexedDB and never reached Postgres or admin ledgers.
-- =============================================================================

-- 1. Add route and notes columns to public.rides
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS route text,
  ADD COLUMN IF NOT EXISTS notes text;

-- 2. Trigger function to normalize route/notes and auto-resolve/create payers
CREATE OR REPLACE FUNCTION public.resolve_ride_payer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_name text;
  v_payer_id uuid;
  v_payer_name text;
BEGIN
  NEW.route := nullif(trim(coalesce(NEW.route, '')), '');
  NEW.notes := nullif(trim(coalesce(NEW.notes, '')), '');

  IF NEW.payment_method = 'Voucher' THEN
    v_clean_name := nullif(regexp_replace(trim(coalesce(NEW.payer_name, '')), '\s+', ' ', 'g'), '');

    IF NEW.payer_id IS NULL AND v_clean_name IS NOT NULL THEN
      -- Serialize lookups/creations of the same normalized payer name so offline batch syncs never create duplicates.
      PERFORM pg_advisory_xact_lock(hashtext('ride_payer:' || lower(v_clean_name)));

      SELECT p.id, p.name
      INTO v_payer_id, v_payer_name
      FROM public.payers p
      WHERE lower(regexp_replace(trim(p.name), '\s+', ' ', 'g')) = lower(v_clean_name)
      ORDER BY (p.status = 'Active') DESC, p.created_at ASC
      LIMIT 1;

      IF v_payer_id IS NULL THEN
        INSERT INTO public.payers (name, type, status)
        VALUES (v_clean_name, 'Organization', 'Active')
        RETURNING id, name INTO v_payer_id, v_payer_name;
      END IF;

      NEW.payer_id := v_payer_id;
      NEW.payer_name := v_payer_name;
    ELSIF NEW.payer_id IS NOT NULL AND v_clean_name IS NULL THEN
      SELECT p.name INTO v_payer_name
      FROM public.payers p
      WHERE p.id = NEW.payer_id;

      IF v_payer_name IS NOT NULL THEN
        NEW.payer_name := v_payer_name;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rides_a_resolve_payer ON public.rides;
CREATE TRIGGER rides_a_resolve_payer
  BEFORE INSERT OR UPDATE ON public.rides
  FOR EACH ROW
  EXECUTE FUNCTION public.resolve_ride_payer();

-- 3. One-time backfill for any existing voucher rides that already have payer_name but payer_id IS NULL
DO $$
DECLARE
  rec record;
  v_payer_id uuid;
  v_payer_name text;
BEGIN
  FOR rec IN
    SELECT DISTINCT regexp_replace(trim(r.payer_name), '\s+', ' ', 'g') AS clean_name
    FROM public.rides r
    WHERE r.payment_method = 'Voucher'
      AND r.payer_id IS NULL
      AND nullif(trim(coalesce(r.payer_name, '')), '') IS NOT NULL
  LOOP
    SELECT p.id, p.name
    INTO v_payer_id, v_payer_name
    FROM public.payers p
    WHERE lower(regexp_replace(trim(p.name), '\s+', ' ', 'g')) = lower(rec.clean_name)
    ORDER BY (p.status = 'Active') DESC, p.created_at ASC
    LIMIT 1;

    IF v_payer_id IS NULL THEN
      INSERT INTO public.payers (name, type, status)
      VALUES (rec.clean_name, 'Organization', 'Active')
      RETURNING id, name INTO v_payer_id, v_payer_name;
    END IF;

    UPDATE public.rides r
    SET payer_id = v_payer_id,
        payer_name = v_payer_name
    WHERE r.payment_method = 'Voucher'
      AND r.payer_id IS NULL
      AND lower(regexp_replace(trim(coalesce(r.payer_name, '')), '\s+', ' ', 'g')) = lower(rec.clean_name);
  END LOOP;
END $$;

-- 4. Update custom-range RPCs to include route, notes, and coalesce(p.name, r.payer_name)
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
      'notes', r.notes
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
      'receipt_image_url', e.receipt_image_url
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

REVOKE ALL ON FUNCTION public.get_driver_range_records(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_range_records(uuid, date, date) TO authenticated;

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
      'notes', r.notes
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
      'receipt_image_url', e.receipt_image_url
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

REVOKE ALL ON FUNCTION public.get_vehicle_range_records(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vehicle_range_records(uuid, date, date) TO authenticated;

-- 5. Update get_vehicle_month_report, get_driver_profile, get_driver_vouchers, get_driver_statement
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
BEGIN
  PERFORM public._require_admin();

  SELECT jsonb_build_object('id', id, 'plate_number', plate_number, 'make', make, 'model', model, 'year', year)
    INTO v_vehicle FROM vehicles WHERE id = p_vehicle_id;
  IF v_vehicle IS NULL THEN
    RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_calc FROM salary_calculations WHERE vehicle_id = p_vehicle_id AND period_start = v_start;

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
        'collected_by', r.collected_by_name, 'collected_by_role', r.collected_by_role, 'collected_at', r.collected_at)
        ORDER BY r.ride_date, r.id), '[]'::jsonb)
      FROM rides r
      LEFT JOIN drivers d ON d.id = r.driver_id
      LEFT JOIN payers py ON py.id = r.payer_id
      WHERE r.vehicle_id = p_vehicle_id AND r.payment_method = 'Voucher'
        AND r.ride_date BETWEEN v_start AND v_end),
    'expenses', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'date', e.expense_date, 'kind', CASE WHEN e.allocation = 'Vehicle' THEN 'vehicle' ELSE 'charged' END,
        'category', e.category, 'description', e.description, 'amount', e.amount,
        'paid_by', e.paid_by, 'payment_method', e.payment_method, 'driver', d.name,
        'receipt', e.receipt_image_url)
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
    'payout', CASE WHEN v_calc.id IS NULL THEN NULL ELSE jsonb_build_object(
      'calculation_id', v_calc.id, 'status', v_calc.status,
      'total_revenue', v_calc.total_revenue, 'total_expenses', v_calc.total_expenses,
      'company_expenses', v_calc.company_expenses, 'charged_expenses', v_calc.charged_expenses,
      'adjustments_total', v_calc.adjustments_total, 'driver_pay_total', v_calc.driver_pay_total,
      'net_revenue', v_calc.net_revenue,
      'loss_brought_forward', v_calc.loss_brought_forward, 'loss_carried_forward', v_calc.loss_carried_forward,
      'company_net', greatest(v_calc.net_revenue - v_calc.driver_pay_total - v_calc.loss_brought_forward, 0),
      'admin_notes', v_calc.admin_notes,
      'calculated_at', v_calc.calculated_at, 'finalized_at', v_calc.finalized_at) END,
    'driver_pay', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'driver', d.name, 'type', dp.compensation_type,
        'commission_percentage', dp.commission_percentage, 'fixed_salary_amount', dp.fixed_salary_amount,
        'bonus_rate', dp.bonus_rate, 'days_applied', dp.days_applied, 'base_net', dp.base_net,
        'commission_amount', dp.commission_amount, 'salary_amount', dp.salary_amount,
        'bonus_amount', dp.bonus_amount, 'amount', dp.driver_pay_amount) ORDER BY d.name), '[]'::jsonb)
      FROM driver_pay_calculations dp JOIN drivers d ON d.id = dp.driver_id
      WHERE dp.calculation_id = v_calc.id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_driver_profile(p_driver_id uuid, p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_end date := (date_trunc('month', p_month::timestamp) + interval '1 month - 1 day')::date;
  d drivers%ROWTYPE;
BEGIN
  PERFORM public._require_admin();
  SELECT * INTO d FROM drivers WHERE id = p_driver_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'period', jsonb_build_object('start', v_start, 'end', v_end),
    'driver', jsonb_build_object(
      'id', d.id, 'driver_code', d.driver_code, 'name', d.name, 'username', d.username,
      'phone', d.phone, 'iqama_number', d.iqama_number, 'iqama_expiry', d.iqama_expiry,
      'agreement_notes', d.agreement_notes, 'agreement_version', d.agreement_version,
      'agreement_accepted_at', d.agreement_accepted_at, 'agreement_accepted_version', d.agreement_accepted_version,
      'status', d.status, 'vehicle_id', d.vehicle_id, 'created_at', d.created_at,
      'last_activity', (SELECT max(t) FROM (
          SELECT max(created_at) AS t FROM rides WHERE driver_id = d.id
          UNION ALL SELECT max(created_at) FROM expenses WHERE driver_id = d.id
          UNION ALL SELECT max(created_at) FROM cash_handovers WHERE driver_id = d.id) x)),
    'vehicle', (SELECT jsonb_build_object('id', v.id, 'make', v.make, 'model', v.model,
                  'plate_number', v.plate_number, 'year', v.year,
                  'since', (SELECT max(a.assigned_from) FROM driver_vehicle_assignments a
                            WHERE a.driver_id = d.id AND a.vehicle_id = v.id AND a.assigned_to IS NULL))
                FROM vehicles v WHERE v.id = d.vehicle_id),
    'driverCompensation', (SELECT jsonb_build_object(
                             'compensation_type', dc.compensation_type, 'commission_percentage', dc.commission_percentage,
                             'fixed_salary_amount', dc.fixed_salary_amount, 'bonus_rate', dc.bonus_rate,
                             'effective_from', dc.effective_from, 'effective_to', dc.effective_to)
                           FROM driver_compensation dc
                           WHERE dc.driver_id = d.id AND dc.vehicle_id = d.vehicle_id
                             AND dc.effective_from <= v_end AND (dc.effective_to IS NULL OR dc.effective_to > v_start)
                           ORDER BY dc.effective_from DESC LIMIT 1),
    'rides', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', r.id, 'ride_date', r.ride_date, 'amount', r.amount, 'payment_method', r.payment_method,
                'payment_status', r.payment_status, 'payer_id', r.payer_id,
                'payer_name', coalesce(py.name, nullif(trim(r.payer_name), '')),
                'reference', r.reference, 'route', r.route, 'notes', r.notes,
                'created_at', r.created_at,
                'payers', CASE WHEN coalesce(py.name, nullif(trim(r.payer_name), '')) IS NULL THEN NULL
                               ELSE jsonb_build_object('name', coalesce(py.name, nullif(trim(r.payer_name), ''))) END,
                'vehicles', CASE WHEN v.id IS NULL THEN NULL ELSE jsonb_build_object('plate_number', v.plate_number) END)
                ORDER BY r.ride_date DESC, r.created_at DESC), '[]'::jsonb)
              FROM rides r LEFT JOIN payers py ON py.id = r.payer_id LEFT JOIN vehicles v ON v.id = r.vehicle_id
              WHERE r.driver_id = d.id AND r.ride_date BETWEEN v_start AND v_end),
    'expenses', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'id', e.id, 'expense_date', e.expense_date, 'amount', e.amount, 'category', e.category,
                   'description', e.description, 'receipt_image_url', e.receipt_image_url, 'paid_by', e.paid_by,
                   'payment_method', e.payment_method, 'allocation', e.allocation, 'review_status', e.review_status,
                   'created_at', e.created_at,
                   'vehicles', CASE WHEN v.id IS NULL THEN NULL ELSE jsonb_build_object('plate_number', v.plate_number) END)
                   ORDER BY e.expense_date DESC, e.created_at DESC), '[]'::jsonb)
                 FROM expenses e LEFT JOIN vehicles v ON v.id = e.vehicle_id
                 WHERE e.driver_id = d.id AND e.expense_date BETWEEN v_start AND v_end),
    'balance', (SELECT jsonb_build_object('carried_forward', s.carried_forward, 'period_start', s.period_start)
                FROM driver_settlements s WHERE s.driver_id = d.id ORDER BY s.period_start DESC LIMIT 1)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_driver_vouchers(
  p_driver_id uuid,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_outstanding_only boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._require_admin();
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'ride_id', r.id, 'date', r.ride_date, 'vehicle', v.plate_number,
      'payer_id', r.payer_id,
      'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
      'reference', r.reference, 'route', r.route, 'amount', r.amount,
      'status', r.payment_status,
      'collected_by', r.collected_by_name, 'collected_by_role', r.collected_by_role, 'collected_at', r.collected_at)
      ORDER BY r.ride_date DESC, r.created_at DESC), '[]'::jsonb)
    FROM rides r
    LEFT JOIN payers py ON py.id = r.payer_id
    LEFT JOIN vehicles v ON v.id = r.vehicle_id
    WHERE r.driver_id = p_driver_id AND r.payment_method = 'Voucher'
      AND (p_from IS NULL OR r.ride_date >= p_from)
      AND (p_to IS NULL OR r.ride_date <= p_to)
      AND (NOT coalesce(p_outstanding_only, false) OR r.payment_status = 'Outstanding')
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
        'date', r.ride_date, 'vehicle', v.plate_number, 'route', r.route, 'amount', r.amount) ORDER BY r.ride_date, r.created_at), '[]'::jsonb)
      FROM rides r LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.driver_id = p_driver_id AND r.payment_method = 'Cash' AND r.payment_status <> 'Cancelled'
        AND r.ride_date >= v_start AND r.ride_date < v_end),
    'vouchers_collected', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'ride_date', r.ride_date, 'collected_on', (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date,
        'vehicle', v.plate_number,
        'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
        'reference', r.reference, 'route', r.route, 'amount', r.amount)
        ORDER BY r.collected_at), '[]'::jsonb)
      FROM rides r LEFT JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN payers py ON py.id = r.payer_id
      WHERE r.driver_id = p_driver_id AND r.payment_method = 'Voucher'
        AND r.payment_status = 'Collected' AND r.collected_by_role = 'driver'
        AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date >= v_start
        AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date < v_end),
    'expenses_paid', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'date', e.expense_date, 'vehicle', v.plate_number, 'category', e.category, 'description', e.description,
        'amount', e.amount, 'from', CASE WHEN e.payment_method = 'Cash' THEN 'cash in hand' ELSE 'own money' END)
        ORDER BY e.expense_date, e.created_at), '[]'::jsonb)
      FROM expenses e LEFT JOIN vehicles v ON v.id = e.vehicle_id
      WHERE e.driver_id = p_driver_id AND e.paid_by = 'driver'
        AND e.expense_date >= v_start AND e.expense_date < v_end),
    'handovers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'date', h.handover_date, 'amount', h.amount, 'status', h.status, 'method', h.method,
        'reference', h.reference, 'admin_note', h.admin_note) ORDER BY h.handover_date, h.created_at), '[]'::jsonb)
      FROM cash_handovers h
      WHERE h.driver_id = p_driver_id AND h.handover_date >= v_start AND h.handover_date < v_end)
  );
END;
$$;
