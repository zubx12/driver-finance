-- =============================================================================
-- Remove Partner Portal (Part 2): Simplify payout engine, reports, and close
-- =============================================================================

-- 1. Drop vehicle_partners 100%-split constraint trigger/functions
DROP TRIGGER IF EXISTS vehicle_partners_total_100 ON public.vehicle_partners;
DROP FUNCTION IF EXISTS public._vehicle_partners_total_trigger();
DROP FUNCTION IF EXISTS public._assert_vehicle_split_totals(uuid);

-- 2. Simplify _salary_compute: revenue - expenses - driver pay = company net
--    No partner equity splits or salary_calculation_shares.
CREATE OR REPLACE FUNCTION public._salary_compute(p_vehicle_id uuid, p_month date)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_next date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_end date := v_next - 1;
  v_days int := v_next - v_start;

  v_revenue numeric(12,2);
  v_expenses numeric(12,2);
  v_net numeric(12,2);
  v_company numeric(12,2) := 0;
  v_charged numeric(12,2) := 0;
  v_adjust numeric(12,2) := 0;
  v_loss_in numeric(12,2) := 0;
  v_driver_total numeric(12,2) := 0;
  v_company_net numeric(12,2);
  v_loss_out numeric(12,2) := 0;

  c record;
  v_seg_days int;
  v_seg_net numeric(12,2);
  v_commission numeric(12,2);
  v_salary numeric(12,2);
  v_bonus numeric(12,2);

  v_driver_pay jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id) THEN
    RAISE EXCEPTION 'Vehicle % not found', p_vehicle_id USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(sum(total_revenue), 0), coalesce(sum(total_expenses), 0)
    INTO v_revenue, v_expenses
  FROM daily_summary
  WHERE vehicle_id = p_vehicle_id AND summary_date >= v_start AND summary_date < v_next;
  v_net := v_revenue - v_expenses;

  SELECT coalesce(company_expenses, 0) INTO v_company
  FROM salary_calculations
  WHERE vehicle_id = p_vehicle_id AND period_start = v_start;
  v_company := coalesce(v_company, 0);

  SELECT coalesce(sum(amount), 0) INTO v_charged
  FROM expenses
  WHERE charged_vehicle_id = p_vehicle_id AND review_status = 'charged'
    AND expense_date >= v_start AND expense_date < v_next;

  SELECT coalesce(sum(amount), 0) INTO v_adjust
  FROM salary_adjustments
  WHERE vehicle_id = p_vehicle_id AND period_start = v_start;

  SELECT loss_carried_forward INTO v_loss_in
  FROM salary_calculations
  WHERE vehicle_id = p_vehicle_id AND status = 'finalized' AND period_start < v_start
  ORDER BY period_start DESC
  LIMIT 1;
  v_loss_in := coalesce(v_loss_in, 0);

  FOR c IN
    SELECT dc.id, dc.driver_id, dc.compensation_type, dc.commission_percentage,
           dc.fixed_salary_amount, coalesce(dc.bonus_rate, 0) AS bonus_rate,
           greatest(dc.effective_from, v_start) AS seg_from,
           least(coalesce(dc.effective_to, v_next), v_next) AS seg_to
    FROM driver_compensation dc
    WHERE dc.vehicle_id = p_vehicle_id
      AND dc.effective_from < v_next
      AND (dc.effective_to IS NULL OR dc.effective_to > v_start)
    ORDER BY dc.driver_id, dc.effective_from
  LOOP
    v_seg_days := c.seg_to - c.seg_from;
    CONTINUE WHEN v_seg_days <= 0;

    SELECT coalesce(sum(net_revenue), 0) INTO v_seg_net
    FROM daily_summary
    WHERE vehicle_id = p_vehicle_id AND driver_id = c.driver_id
      AND summary_date >= c.seg_from AND summary_date < c.seg_to;

    v_commission := 0;
    v_salary := 0;
    v_bonus := 0;
    IF c.compensation_type = 'commission' THEN
      v_commission := round(greatest(v_seg_net, 0) * c.commission_percentage / 100, 2);
    ELSE
      v_salary := round(coalesce(c.fixed_salary_amount, 0) * v_seg_days / v_days, 2);
      IF v_seg_net > 0 AND c.bonus_rate > 0 THEN
        v_bonus := round(v_seg_net * c.bonus_rate / 100, 2);
      END IF;
    END IF;

    v_driver_total := v_driver_total + v_commission + v_salary + v_bonus;
    v_driver_pay := v_driver_pay || jsonb_build_object(
      'driver_id', c.driver_id,
      'driver_compensation_id', c.id,
      'compensation_type', c.compensation_type,
      'commission_percentage', c.commission_percentage,
      'fixed_salary_amount', c.fixed_salary_amount,
      'bonus_rate', c.bonus_rate,
      'days_applied', v_seg_days,
      'base_net', v_seg_net,
      'commission_amount', v_commission,
      'salary_amount', v_salary,
      'bonus_amount', v_bonus,
      'driver_pay_amount', v_commission + v_salary + v_bonus
    );
  END LOOP;

  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object(
           'type', 'unassigned_compensation', 'driver_id', dc.driver_id,
           'message', 'Driver has pay terms with no vehicle; they were not included. Set pay on the vehicle setup screen.')), '[]'::jsonb)
    INTO v_warnings
  FROM driver_compensation dc
  WHERE dc.vehicle_id IS NULL
    AND dc.effective_from < v_next
    AND (dc.effective_to IS NULL OR dc.effective_to > v_start)
    AND EXISTS (
      SELECT 1 FROM daily_summary ds
      WHERE ds.vehicle_id = p_vehicle_id AND ds.driver_id = dc.driver_id
        AND ds.summary_date >= v_start AND ds.summary_date < v_next
    );

  v_company_net := v_net - v_company - v_charged + v_adjust - v_driver_total - v_loss_in;
  IF v_company_net < 0 THEN
    v_loss_out := -v_company_net;
    v_company_net := 0;
  END IF;

  IF v_net - v_company - v_charged + v_adjust
     <> v_driver_total + v_company_net + v_loss_in - v_loss_out THEN
    RAISE EXCEPTION 'Payout does not reconcile for vehicle % in % (internal error)', p_vehicle_id, v_start;
  END IF;

  RETURN jsonb_build_object(
    'vehicle_id', p_vehicle_id,
    'period_start', v_start,
    'period_end', v_end,
    'total_revenue', v_revenue,
    'total_expenses', v_expenses,
    'company_expenses', v_company,
    'charged_expenses', v_charged,
    'adjustments_total', v_adjust,
    'net_revenue', v_net - v_company - v_charged + v_adjust,
    'driver_pay_total', v_driver_total,
    'loss_brought_forward', v_loss_in,
    'loss_carried_forward', v_loss_out,
    'company_retained', 0,
    'company_net', v_company_net,
    'driver_pay', v_driver_pay,
    'warnings', v_warnings
  );
END;
$$;

-- 3. Simplify _salary_write (no salary_calculation_shares)
CREATE OR REPLACE FUNCTION public._salary_write(p_vehicle_id uuid, p_month date)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_result jsonb;
  v_calc_id uuid;
  v_status text;
BEGIN
  PERFORM 1 FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehicle % not found', p_vehicle_id USING ERRCODE = 'P0002';
  END IF;

  SELECT id, status INTO v_calc_id, v_status
  FROM salary_calculations
  WHERE vehicle_id = p_vehicle_id AND period_start = v_start;
  IF v_status = 'finalized' THEN
    RAISE EXCEPTION 'The % payout for this vehicle is already finalized', to_char(v_start, 'FMMonth YYYY')
      USING ERRCODE = '42501';
  END IF;

  v_result := public._salary_compute(p_vehicle_id, v_start);

  IF v_calc_id IS NULL THEN
    INSERT INTO salary_calculations (
      vehicle_id, period_start, period_end, status,
      total_revenue, total_expenses, company_expenses, charged_expenses, adjustments_total, net_revenue, driver_pay_total,
      loss_brought_forward, loss_carried_forward, company_retained, warnings, calculated_at
    ) VALUES (
      p_vehicle_id, v_start, (v_result ->> 'period_end')::date, 'draft',
      (v_result ->> 'total_revenue')::numeric, (v_result ->> 'total_expenses')::numeric,
      (v_result ->> 'company_expenses')::numeric, (v_result ->> 'charged_expenses')::numeric,
      (v_result ->> 'adjustments_total')::numeric,
      (v_result ->> 'net_revenue')::numeric,
      (v_result ->> 'driver_pay_total')::numeric, (v_result ->> 'loss_brought_forward')::numeric,
      (v_result ->> 'loss_carried_forward')::numeric, 0,
      v_result -> 'warnings', now()
    )
    RETURNING id INTO v_calc_id;
  ELSE
    DELETE FROM driver_pay_calculations WHERE calculation_id = v_calc_id;
    UPDATE salary_calculations SET
      period_end = (v_result ->> 'period_end')::date,
      total_revenue = (v_result ->> 'total_revenue')::numeric,
      total_expenses = (v_result ->> 'total_expenses')::numeric,
      charged_expenses = (v_result ->> 'charged_expenses')::numeric,
      adjustments_total = (v_result ->> 'adjustments_total')::numeric,
      net_revenue = (v_result ->> 'net_revenue')::numeric,
      driver_pay_total = (v_result ->> 'driver_pay_total')::numeric,
      loss_brought_forward = (v_result ->> 'loss_brought_forward')::numeric,
      loss_carried_forward = (v_result ->> 'loss_carried_forward')::numeric,
      company_retained = 0,
      warnings = v_result -> 'warnings',
      calculated_at = now()
    WHERE id = v_calc_id;
  END IF;

  INSERT INTO driver_pay_calculations (
    calculation_id, driver_id, driver_compensation_id, compensation_type,
    commission_percentage, fixed_salary_amount, bonus_rate, days_applied, base_net,
    commission_amount, salary_amount, bonus_amount, driver_pay_amount
  )
  SELECT v_calc_id, d.driver_id, d.driver_compensation_id, d.compensation_type,
         d.commission_percentage, d.fixed_salary_amount, d.bonus_rate, d.days_applied, d.base_net,
         d.commission_amount, d.salary_amount, d.bonus_amount, d.driver_pay_amount
  FROM jsonb_to_recordset(v_result -> 'driver_pay') AS d(
    driver_id uuid, driver_compensation_id uuid, compensation_type text,
    commission_percentage numeric, fixed_salary_amount numeric, bonus_rate numeric,
    days_applied int, base_net numeric, commission_amount numeric, salary_amount numeric,
    bonus_amount numeric, driver_pay_amount numeric
  );

  RETURN v_calc_id;
END;
$$;

-- 4. Simplify finalize_salary (no partner settlements inserted)
CREATE OR REPLACE FUNCTION public.finalize_salary(p_calc_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_calc salary_calculations%ROWTYPE;
  v_fresh jsonb;
BEGIN
  PERFORM public._require_admin();

  SELECT * INTO v_calc FROM salary_calculations WHERE id = p_calc_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Calculation not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_calc.status = 'finalized' THEN
    RAISE EXCEPTION 'This payout is already finalized' USING ERRCODE = '42501';
  END IF;
  IF v_calc.period_start <> date_trunc('month', v_calc.period_start::timestamp)::date
     OR v_calc.period_end <> (date_trunc('month', v_calc.period_start::timestamp) + interval '1 month - 1 day')::date THEN
    RAISE EXCEPTION 'This draft does not cover a whole calendar month. Re-run the month before finalizing.'
      USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM salary_calculations
    WHERE vehicle_id = v_calc.vehicle_id AND status = 'draft' AND period_start < v_calc.period_start
  ) THEN
    RAISE EXCEPTION 'Finalize or delete this vehicle''s earlier draft months first (losses carry forward in order).'
      USING ERRCODE = '22023';
  END IF;

  v_fresh := public._salary_compute(v_calc.vehicle_id, v_calc.period_start);
  IF (v_fresh ->> 'net_revenue')::numeric <> v_calc.net_revenue
     OR (v_fresh ->> 'driver_pay_total')::numeric <> v_calc.driver_pay_total
     OR (v_fresh ->> 'loss_brought_forward')::numeric <> v_calc.loss_brought_forward
     OR (v_fresh ->> 'loss_carried_forward')::numeric <> v_calc.loss_carried_forward
     OR EXISTS (
       (SELECT driver_compensation_id, driver_pay_amount FROM jsonb_to_recordset(v_fresh -> 'driver_pay') AS x(driver_compensation_id uuid, driver_pay_amount numeric)
        EXCEPT
        SELECT driver_compensation_id, driver_pay_amount FROM driver_pay_calculations WHERE calculation_id = p_calc_id)
       UNION ALL
       (SELECT driver_compensation_id, driver_pay_amount FROM driver_pay_calculations WHERE calculation_id = p_calc_id
        EXCEPT
        SELECT driver_compensation_id, driver_pay_amount FROM jsonb_to_recordset(v_fresh -> 'driver_pay') AS x(driver_compensation_id uuid, driver_pay_amount numeric))
     )
  THEN
    RAISE EXCEPTION 'The data changed since this draft was calculated. Re-run the month, review it, then finalize.'
      USING ERRCODE = '40001';
  END IF;

  UPDATE salary_calculations
  SET status = 'finalized', finalized_at = now(), finalized_by = auth.uid()
  WHERE id = p_calc_id;
END;
$$;

REVOKE ALL ON FUNCTION public._salary_compute(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_write(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_salary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_salary(uuid) TO authenticated;

-- 5. Replace set_vehicle_setup with set_vehicle_driver_pay (no partner splits)
DROP FUNCTION IF EXISTS public.set_vehicle_setup(uuid, jsonb, jsonb, date);

CREATE OR REPLACE FUNCTION public.set_vehicle_driver_pay(
  p_vehicle_id uuid,
  p_driver_pay jsonb,
  p_effective_from date DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from date := coalesce(p_effective_from, public.app_today());
  v_drivers uuid[];
  v_driver_id uuid;
  v_type text;
  v_commission numeric;
  v_salary numeric;
  v_bonus numeric;
BEGIN
  PERFORM public._require_admin();

  PERFORM 1 FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._assert_not_finalized(p_vehicle_id, v_from);

  IF p_driver_pay IS NULL OR jsonb_typeof(p_driver_pay) = 'null' THEN
    RETURN;
  END IF;

  v_type := p_driver_pay ->> 'compensation_type';
  v_commission := nullif(p_driver_pay ->> 'commission_percentage', '')::numeric;
  v_salary := nullif(p_driver_pay ->> 'fixed_salary_amount', '')::numeric;
  v_bonus := coalesce(nullif(p_driver_pay ->> 'bonus_rate', '')::numeric, 0);

  IF v_type NOT IN ('commission', 'fixed_salary') OR v_type IS NULL THEN
    RAISE EXCEPTION 'Driver pay type must be commission or fixed_salary' USING ERRCODE = '22023';
  END IF;
  IF v_type = 'commission' THEN
    v_salary := NULL;
    IF v_commission IS NULL OR v_commission <= 0 OR v_commission > 100 THEN
      RAISE EXCEPTION 'Commission must be above 0 and at most 100%%' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_commission := NULL;
    IF v_salary IS NULL OR v_salary < 0 THEN
      RAISE EXCEPTION 'Fixed salary must be zero or more' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_bonus < 0 OR v_bonus > 100 THEN
    RAISE EXCEPTION 'Bonus rate must be between 0 and 100%%' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(id) INTO v_drivers FROM drivers WHERE vehicle_id = p_vehicle_id AND status = 'Active';
  IF v_drivers IS NULL THEN
    RAISE EXCEPTION 'Assign an active driver to this vehicle before setting driver pay' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_drivers) > 1 THEN
    RAISE EXCEPTION 'More than one active driver is assigned to this vehicle' USING ERRCODE = '22023';
  END IF;
  v_driver_id := v_drivers[1];

  IF EXISTS (
    SELECT 1 FROM driver_compensation
    WHERE driver_id = v_driver_id AND vehicle_id = p_vehicle_id
      AND effective_from <= v_from AND (effective_to IS NULL OR effective_to > v_from)
      AND compensation_type = v_type
      AND commission_percentage IS NOT DISTINCT FROM v_commission::numeric(5,2)
      AND fixed_salary_amount IS NOT DISTINCT FROM v_salary::numeric(10,2)
      AND bonus_rate = v_bonus::numeric(5,2)
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM driver_compensation
    WHERE driver_id = v_driver_id AND vehicle_id = p_vehicle_id AND effective_from > v_from
  ) THEN
    RAISE EXCEPTION 'This driver has pay terms starting after %; remove them first', v_from USING ERRCODE = '22023';
  END IF;

  PERFORM public._close_driver_compensation(v_driver_id, p_vehicle_id, v_from);
  INSERT INTO driver_compensation (
    driver_id, vehicle_id, compensation_type, commission_percentage,
    fixed_salary_amount, bonus_rate, pay_frequency, effective_from
  ) VALUES (
    v_driver_id, p_vehicle_id, v_type, v_commission, v_salary, v_bonus, 'monthly', v_from
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_vehicle_driver_pay(uuid, jsonb, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_vehicle_driver_pay(uuid, jsonb, date) TO authenticated;

-- 6. Simplify _month_close_status (3 steps: review -> payouts -> settle drivers)
CREATE OR REPLACE FUNCTION public._month_close_status(p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_next date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_ended boolean := v_next <= public.app_today();
  v_handovers jsonb;
  v_expenses jsonb;
  v_vehicles jsonb;
  v_drivers jsonb;
  v_close month_closes%ROWTYPE;
  v_open jsonb := '[]'::jsonb;
  d jsonb;
BEGIN
  SELECT jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0))
    INTO v_handovers
  FROM cash_handovers
  WHERE status = 'submitted' AND handover_date >= v_start AND handover_date < v_next;

  SELECT jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0))
    INTO v_expenses
  FROM expenses
  WHERE allocation <> 'Vehicle' AND review_status = 'unreviewed'
    AND expense_date >= v_start AND expense_date < v_next;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'vehicle_id', ve.id, 'vehicle', ve.plate_number,
           'status', coalesce(sc.status, 'missing'), 'net_revenue', sc.net_revenue)
           ORDER BY ve.plate_number), '[]'::jsonb)
    INTO v_vehicles
  FROM vehicles ve
  LEFT JOIN salary_calculations sc ON sc.vehicle_id = ve.id AND sc.period_start = v_start
  WHERE ve.status = 'Active'
     OR sc.id IS NOT NULL
     OR EXISTS (SELECT 1 FROM daily_summary ds
                WHERE ds.vehicle_id = ve.id AND ds.summary_date >= v_start AND ds.summary_date < v_next);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'driver_id', s ->> 'driver_id', 'driver', s ->> 'driver_name', 'status', s ->> 'status',
           'closing_balance', (s ->> 'closing_balance')::numeric,
           'carried_forward', (s ->> 'carried_forward')::numeric)
           ORDER BY s ->> 'driver_name'), '[]'::jsonb)
    INTO v_drivers
  FROM jsonb_array_elements(public.get_driver_settlements(v_start)) s;

  IF NOT v_ended THEN
    v_open := v_open || to_jsonb('The month has not ended yet'::text);
  END IF;
  IF (v_handovers ->> 'count')::int > 0 THEN
    v_open := v_open || to_jsonb(format('%s cash handover(s) to confirm or dispute', v_handovers ->> 'count'));
  END IF;
  IF (v_expenses ->> 'count')::int > 0 THEN
    v_open := v_open || to_jsonb(format('%s driver/company expense(s) to review', v_expenses ->> 'count'));
  END IF;
  FOR d IN SELECT x FROM jsonb_array_elements(v_vehicles) x WHERE x ->> 'status' <> 'finalized' LOOP
    v_open := v_open || to_jsonb(format('Payout for %s is %s', d ->> 'vehicle',
      CASE d ->> 'status' WHEN 'missing' THEN 'not calculated' ELSE 'a draft (not finalized)' END));
  END LOOP;
  FOR d IN SELECT x FROM jsonb_array_elements(v_drivers) x WHERE x ->> 'status' <> 'closed' LOOP
    v_open := v_open || to_jsonb(format('Driver %s is not settled', d ->> 'driver'));
  END LOOP;

  SELECT * INTO v_close FROM month_closes WHERE period_start = v_start;

  RETURN jsonb_build_object(
    'period_start', v_start,
    'period_end', v_next - 1,
    'month_ended', v_ended,
    'handovers_to_review', v_handovers,
    'expenses_to_review', v_expenses,
    'vehicles', v_vehicles,
    'drivers', v_drivers,
    'open_items', v_open,
    'ready_to_close', jsonb_array_length(v_open) = 0,
    'closed', v_close.id IS NOT NULL,
    'closed_at', v_close.closed_at,
    'close_note', v_close.note
  );
END;
$$;

-- 7. Simplify get_admin_nav_counts
CREATE OR REPLACE FUNCTION public.get_admin_nav_counts()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_handovers int;
  v_expenses int;
  v_corrections int;
  v_vouchers int;
BEGIN
  PERFORM public._require_admin();

  SELECT count(*) INTO v_handovers FROM cash_handovers WHERE status = 'submitted';
  SELECT count(*) INTO v_expenses FROM expenses WHERE allocation <> 'Vehicle' AND review_status = 'unreviewed';
  SELECT count(*) INTO v_corrections FROM correction_requests WHERE status = 'pending';
  SELECT count(*) INTO v_vouchers FROM rides WHERE payment_method = 'Voucher' AND payment_status = 'Outstanding';

  RETURN jsonb_build_object(
    'inbox', v_handovers + v_expenses + v_corrections,
    'handovers', v_handovers,
    'expenses', v_expenses,
    'corrections', v_corrections,
    'vouchers_outstanding', v_vouchers
  );
END;
$$;

-- 8. Simplify get_vehicle_month_report (no owners, handed_to, or partner shares)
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
        'ride_id', r.id, 'date', r.ride_date, 'driver', d.name, 'payer', py.name, 'reference', r.reference,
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

-- 9. Simplify get_driver_profile, get_driver_vouchers, get_driver_history, get_audit_log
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
      'phone', d.phone, 'status', d.status, 'vehicle_id', d.vehicle_id, 'created_at', d.created_at,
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
                'payment_status', r.payment_status, 'payer_id', r.payer_id, 'reference', r.reference,
                'created_at', r.created_at,
                'payers', CASE WHEN py.id IS NULL THEN NULL ELSE jsonb_build_object('name', py.name) END,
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
      'payer_id', r.payer_id, 'payer', py.name, 'reference', r.reference, 'amount', r.amount,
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

CREATE OR REPLACE FUNCTION public.get_driver_history(p_driver_id uuid, p_limit int DEFAULT 50, p_offset int DEFAULT 0)
RETURNS TABLE (
  id uuid, changed_at timestamptz, table_name text, record_id uuid, action text,
  actor text, changes jsonb, snapshot jsonb, total_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public._require_admin();
  RETURN QUERY
  SELECT
    a.id,
    a.changed_at,
    a.table_name,
    a.record_id,
    coalesce(a.action, 'UPDATE'),
    coalesce(
      d.name || ' (driver)',
      u.email,
      CASE WHEN a.changed_by IS NULL THEN 'System' ELSE 'Unknown user' END
    ),
    CASE
      WHEN a.field_changed IS NOT NULL THEN
        jsonb_build_object(a.field_changed, jsonb_build_object('from', a.old_value, 'to', a.new_value))
      WHEN coalesce(a.action, 'UPDATE') = 'UPDATE' THEN (
        SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('from', a.old_values -> k, 'to', a.new_values -> k)), '{}'::jsonb)
        FROM jsonb_object_keys(coalesce(a.new_values, '{}'::jsonb)) k
        WHERE k <> 'updated_at' AND (a.old_values -> k) IS DISTINCT FROM (a.new_values -> k)
      )
    END,
    CASE a.action WHEN 'INSERT' THEN a.new_values WHEN 'DELETE' THEN a.old_values END,
    count(*) OVER ()
  FROM audit_log a
  LEFT JOIN auth.users u ON u.id = a.changed_by
  LEFT JOIN LATERAL (SELECT dr.name FROM drivers dr WHERE dr.linked_auth_id = a.changed_by LIMIT 1) d ON true
  WHERE (a.table_name = 'drivers' AND a.record_id = p_driver_id)
     OR (coalesce(a.new_values, a.old_values) ->> 'driver_id') = p_driver_id::text
  ORDER BY a.changed_at DESC, a.id
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_audit_log(
  p_table text DEFAULT NULL,
  p_record_id uuid DEFAULT NULL,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS TABLE (
  id uuid, changed_at timestamptz, table_name text, record_id uuid, action text,
  actor text, changes jsonb, snapshot jsonb, total_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public._require_admin();
  RETURN QUERY
  SELECT
    a.id,
    a.changed_at,
    a.table_name,
    a.record_id,
    coalesce(a.action, 'UPDATE'),
    coalesce(
      d.name || ' (driver)',
      u.email,
      CASE WHEN a.changed_by IS NULL THEN 'System' ELSE 'Unknown user' END
    ),
    CASE
      WHEN a.field_changed IS NOT NULL THEN
        jsonb_build_object(a.field_changed, jsonb_build_object('from', a.old_value, 'to', a.new_value))
      WHEN coalesce(a.action, 'UPDATE') = 'UPDATE' THEN (
        SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('from', a.old_values -> k, 'to', a.new_values -> k)), '{}'::jsonb)
        FROM jsonb_object_keys(coalesce(a.new_values, '{}'::jsonb)) k
        WHERE k <> 'updated_at' AND (a.old_values -> k) IS DISTINCT FROM (a.new_values -> k)
      )
    END,
    CASE a.action WHEN 'INSERT' THEN a.new_values WHEN 'DELETE' THEN a.old_values END,
    count(*) OVER ()
  FROM audit_log a
  LEFT JOIN auth.users u ON u.id = a.changed_by
  LEFT JOIN LATERAL (SELECT dr.name FROM drivers dr WHERE dr.linked_auth_id = a.changed_by LIMIT 1) d ON true
  WHERE (p_table IS NULL OR a.table_name = p_table)
    AND (p_record_id IS NULL OR a.record_id = p_record_id)
    AND (p_from IS NULL OR a.changed_at >= p_from)
    AND (p_to IS NULL OR a.changed_at < p_to + 1)
  ORDER BY a.changed_at DESC, a.id
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;
