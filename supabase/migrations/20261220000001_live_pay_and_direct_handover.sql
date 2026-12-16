-- =============================================================================
-- Live Driver Pay in Running Balance + Direct Handover & One-Click Settle
-- =============================================================================
-- Removes the hard dependency on visiting "Month End" every time an admin wants
-- to see a driver's true balance (including earned commission/salary up to
-- today), record a confirmed cash/bank handover, or settle a finished month
-- directly from the driver's Cash & Settlements tab.
-- =============================================================================

-- 1. Upgrade get_driver_live_balance: include live estimated pay for unfinalized
--    periods alongside finalized pay so driver commission/salary deducts live.
CREATE OR REPLACE FUNCTION public.get_driver_live_balance(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := public.app_today();
  v_last_closed_start date;
  v_opening numeric(12,2) := 0;
  v_unclosed_from date;
  v_cash numeric(12,2) := 0;
  v_vouchers numeric(12,2) := 0;
  v_expenses numeric(12,2) := 0;
  v_pay numeric(12,2) := 0;
  v_draft_pay numeric(12,2) := 0;
  v_estimated_pay numeric(12,2) := 0;
  v_total_pay numeric(12,2) := 0;
  v_handovers numeric(12,2) := 0;
  v_submitted_count integer := 0;
  v_submitted numeric(12,2) := 0;
  v_balance numeric(12,2) := 0;
  r_comp record;
  m date;
  v_m_start date;
  v_m_end date;
  v_month_next date;
  v_seg_from date;
  v_seg_to date;
  v_seg_days int;
  v_month_days int;
  v_seg_net numeric(12,2);
BEGIN
  IF NOT public.is_admin() AND p_driver_id IS DISTINCT FROM public.my_driver_id() THEN
    RAISE EXCEPTION 'You can only view your own running balance' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = p_driver_id) THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.period_start, s.carried_forward
  INTO v_last_closed_start, v_opening
  FROM public.driver_settlements s
  WHERE s.driver_id = p_driver_id
  ORDER BY s.period_start DESC
  LIMIT 1;

  v_opening := coalesce(v_opening, 0);
  v_unclosed_from := CASE
    WHEN v_last_closed_start IS NULL THEN '1900-01-01'::date
    ELSE (v_last_closed_start + interval '1 month')::date
  END;

  SELECT coalesce(sum(r.amount), 0)
  INTO v_cash
  FROM public.rides r
  WHERE r.driver_id = p_driver_id
    AND r.payment_method = 'Cash'
    AND r.payment_status <> 'Cancelled'
    AND r.ride_date >= v_unclosed_from
    AND r.ride_date <= v_today;

  SELECT coalesce(sum(r.amount), 0)
  INTO v_vouchers
  FROM public.rides r
  WHERE r.driver_id = p_driver_id
    AND r.payment_method = 'Voucher'
    AND r.payment_status = 'Collected'
    AND r.collected_by_role = 'driver'
    AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date >= v_unclosed_from
    AND (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date <= v_today;

  SELECT coalesce(sum(e.amount), 0)
  INTO v_expenses
  FROM public.expenses e
  WHERE e.driver_id = p_driver_id
    AND e.paid_by = 'driver'
    AND e.expense_date >= v_unclosed_from
    AND e.expense_date <= v_today;

  SELECT
    coalesce(sum(d.driver_pay_amount) FILTER (WHERE sc.status = 'finalized'), 0),
    coalesce(sum(d.driver_pay_amount) FILTER (WHERE sc.status = 'draft'), 0)
  INTO v_pay, v_draft_pay
  FROM public.driver_pay_calculations d
  JOIN public.salary_calculations sc ON sc.id = d.calculation_id
  WHERE d.driver_id = p_driver_id
    AND sc.period_start >= v_unclosed_from
    AND sc.period_start <= v_today;

  -- Estimate live pay for unclosed segments whose vehicle-month payout is not finalized yet.
  FOR r_comp IN
    SELECT comp.vehicle_id, comp.compensation_type, comp.commission_percentage,
           comp.fixed_salary_amount, coalesce(comp.bonus_rate, 0) AS bonus_rate,
           comp.effective_from, comp.effective_to
    FROM public.driver_compensation comp
    WHERE comp.driver_id = p_driver_id
      AND comp.vehicle_id IS NOT NULL
      AND comp.effective_from <= v_today
      AND (comp.effective_to IS NULL OR comp.effective_to > v_unclosed_from)
  LOOP
    v_m_start := greatest(
      date_trunc('month', r_comp.effective_from::timestamp)::date,
      date_trunc('month', v_unclosed_from::timestamp)::date
    );
    v_m_end := date_trunc(
      'month',
      least(coalesce((r_comp.effective_to - 1)::timestamp, v_today::timestamp), v_today::timestamp)
    )::date;

    CONTINUE WHEN v_m_start > v_m_end;

    FOR m IN SELECT gs::date FROM generate_series(v_m_start, v_m_end, interval '1 month') gs LOOP
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM public.salary_calculations sc
        WHERE sc.vehicle_id = r_comp.vehicle_id
          AND sc.period_start = m
          AND sc.status = 'finalized'
      );

      v_month_next := (m + interval '1 month')::date;
      v_seg_from := greatest(r_comp.effective_from, m, v_unclosed_from);
      v_seg_to := least(coalesce(r_comp.effective_to, v_month_next), v_month_next, v_today + 1);
      v_seg_days := v_seg_to - v_seg_from;
      CONTINUE WHEN v_seg_days <= 0;

      v_month_days := v_month_next - m;
      SELECT coalesce(sum(ds.net_revenue), 0)
      INTO v_seg_net
      FROM public.daily_summary ds
      WHERE ds.vehicle_id = r_comp.vehicle_id
        AND ds.driver_id = p_driver_id
        AND ds.summary_date >= v_seg_from
        AND ds.summary_date < v_seg_to;

      IF r_comp.compensation_type = 'commission' THEN
        v_estimated_pay := v_estimated_pay
          + round(greatest(v_seg_net, 0) * coalesce(r_comp.commission_percentage, 0) / 100, 2);
      ELSE
        v_estimated_pay := v_estimated_pay
          + round(coalesce(r_comp.fixed_salary_amount, 0) * v_seg_days / v_month_days, 2);
        IF v_seg_net > 0 AND r_comp.bonus_rate > 0 THEN
          v_estimated_pay := v_estimated_pay + round(v_seg_net * r_comp.bonus_rate / 100, 2);
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  SELECT
    coalesce(sum(h.amount) FILTER (WHERE h.status = 'confirmed'), 0),
    count(*) FILTER (WHERE h.status = 'submitted')::integer,
    coalesce(sum(h.amount) FILTER (WHERE h.status = 'submitted'), 0)
  INTO v_handovers, v_submitted_count, v_submitted
  FROM public.cash_handovers h
  WHERE h.driver_id = p_driver_id
    AND h.handover_date >= v_unclosed_from
    AND h.handover_date <= v_today;

  v_total_pay := v_pay + v_estimated_pay;
  v_balance := v_opening + v_cash + v_vouchers - v_expenses - v_total_pay - v_handovers;

  RETURN jsonb_build_object(
    'driver_id', p_driver_id,
    'as_of', v_today,
    'last_closed_month', v_last_closed_start,
    'unclosed_from', CASE WHEN v_last_closed_start IS NULL THEN NULL ELSE v_unclosed_from END,
    'opening_balance', v_opening,
    'cash_collected', v_cash,
    'vouchers_collected', v_vouchers,
    'expenses_paid', v_expenses,
    'driver_pay', v_pay,
    'estimated_pay', v_estimated_pay,
    'total_driver_pay', v_total_pay,
    'draft_driver_pay', v_draft_pay,
    'handovers_confirmed', v_handovers,
    'handovers_submitted_count', v_submitted_count,
    'handovers_submitted', v_submitted,
    'running_balance', v_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_driver_live_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_live_balance(uuid) TO authenticated;

-- 2. Admin direct confirmed cash handover recording
CREATE OR REPLACE FUNCTION public.admin_record_handover(
  p_driver_id uuid,
  p_amount numeric,
  p_handover_date date DEFAULT public.app_today(),
  p_method text DEFAULT 'cash',
  p_reference text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vehicle_id uuid;
  v_id uuid;
  v_amt numeric(12,2) := round(coalesce(p_amount, 0), 2);
BEGIN
  PERFORM public._require_admin();

  SELECT vehicle_id INTO v_vehicle_id
  FROM public.drivers
  WHERE id = p_driver_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Handover amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_method IS NULL OR p_method NOT IN ('cash', 'bank_transfer') THEN
    RAISE EXCEPTION 'Handover method must be cash or bank_transfer' USING ERRCODE = '22023';
  END IF;

  IF p_handover_date IS NULL OR p_handover_date > public.app_today() THEN
    RAISE EXCEPTION 'Handover date cannot be in the future' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.cash_handovers (
    driver_id, vehicle_id, amount, handover_date, method,
    reference, notes, status, reviewed_by, reviewed_at, admin_note
  ) VALUES (
    p_driver_id, v_vehicle_id, v_amt, p_handover_date, p_method,
    nullif(trim(coalesce(p_reference, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    'confirmed', auth.uid(), now(), 'Recorded by office'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_handover(uuid, numeric, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_handover(uuid, numeric, date, text, text, text) TO authenticated;

-- 3. One-click finalize unfinalized vehicle payouts for a driver-month + settle month
--    Lets the admin settle a finished month directly from the Driver page without
--    going through a separate Month End screen. Never mutates finalized calculations.
CREATE OR REPLACE FUNCTION public.admin_quick_settle_driver_month(
  p_driver_id uuid,
  p_month date,
  p_settled_amount numeric DEFAULT 0,
  p_method text DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_write_off numeric DEFAULT 0,
  p_write_off_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_next date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_veh_id uuid;
  v_calc_id uuid;
BEGIN
  PERFORM public._require_admin();

  -- Auto-calculate and finalize any unfinalized vehicle payout the driver touched in that month.
  FOR v_veh_id IN
    SELECT DISTINCT used.vehicle_id
    FROM (
      SELECT r.vehicle_id FROM public.rides r
      WHERE r.driver_id = p_driver_id AND r.ride_date >= v_start AND r.ride_date < v_next
      UNION
      SELECT e.vehicle_id FROM public.expenses e
      WHERE e.driver_id = p_driver_id AND e.vehicle_id IS NOT NULL AND e.expense_date >= v_start AND e.expense_date < v_next
      UNION
      SELECT sc.vehicle_id FROM public.driver_pay_calculations d
      JOIN public.salary_calculations sc ON sc.id = d.calculation_id
      WHERE d.driver_id = p_driver_id AND sc.period_start = v_start
    ) used
    WHERE NOT EXISTS (
      SELECT 1 FROM public.salary_calculations sc
      WHERE sc.vehicle_id = used.vehicle_id AND sc.period_start = v_start AND sc.status = 'finalized'
    )
  LOOP
    v_calc_id := public._salary_write(v_veh_id, v_start);
    PERFORM public.finalize_salary(v_calc_id);
  END LOOP;

  RETURN public.close_driver_settlement(
    p_driver_id,
    v_start,
    p_settled_amount,
    p_method,
    p_reference,
    p_note,
    p_write_off,
    p_write_off_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_quick_settle_driver_month(uuid, date, numeric, text, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_quick_settle_driver_month(uuid, date, numeric, text, text, text, numeric, text) TO authenticated;
