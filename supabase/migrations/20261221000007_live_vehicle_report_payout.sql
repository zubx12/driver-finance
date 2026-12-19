-- =============================================================================
-- Migration: Live Payout & Driver Pay in Vehicle Monthly Reports
-- Fixes SAR 0 showing for Driver Pay and Company Net when a month has not been
-- finalized yet (or when a stale draft row exists in salary_calculations).
-- Finalized calculations remain immutable and use stored snapshot figures.
-- =============================================================================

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
    -- Month is still open or only has a draft snapshot: always compute live values
    -- directly from current daily_summary, charged expenses, adjustments, and driver_compensation.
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
        'review_status', e.review_status, 'driver', d.name, 'receipt', e.receipt_image_url)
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
