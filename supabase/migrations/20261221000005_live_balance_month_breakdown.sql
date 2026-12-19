-- =============================================================================
-- Clarify Live Balance vs Single-Month Breakdown (Zero Contradictions)
-- =============================================================================
-- Adds `current_month_estimated_pay`, `office_voucher_revenue`, and
-- `total_net_revenue` to get_driver_live_balance() so:
--   1. The single-month breakdown only deducts that month's live pay (not
--      previous unclosed months' commission/salary).
--   2. The Live Balance card can clearly show when Earned Pay includes
--      commission on Office/Open Vouchers (which are in vehicle revenue but
--      not in driver's Cash+Vouchers collected).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_driver_live_balance(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := public.app_today();
  v_cur_month date := date_trunc('month', public.app_today()::timestamp)::date;
  v_last_closed_start date;
  v_opening numeric(12,2) := 0;
  v_unclosed_from date;
  v_cash numeric(12,2) := 0;
  v_vouchers numeric(12,2) := 0;
  v_office_vouchers numeric(12,2) := 0;
  v_expenses numeric(12,2) := 0;
  v_pay numeric(12,2) := 0;
  v_draft_pay numeric(12,2) := 0;
  v_estimated_pay numeric(12,2) := 0;
  v_current_month_estimated_pay numeric(12,2) := 0;
  v_total_net_revenue numeric(12,2) := 0;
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
  v_seg_pay numeric(12,2);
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

  SELECT coalesce(sum(r.amount), 0)
  INTO v_office_vouchers
  FROM public.rides r
  WHERE r.driver_id = p_driver_id
    AND r.payment_method = 'Voucher'
    AND r.payment_status <> 'Cancelled'
    AND NOT (r.payment_status = 'Collected' AND r.collected_by_role = 'driver')
    AND r.ride_date >= v_unclosed_from
    AND r.ride_date <= v_today;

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

      v_total_net_revenue := v_total_net_revenue + v_seg_net;

      v_seg_pay := 0;
      IF r_comp.compensation_type = 'commission' THEN
        v_seg_pay := round(greatest(v_seg_net, 0) * coalesce(r_comp.commission_percentage, 0) / 100, 2);
      ELSE
        v_seg_pay := round(coalesce(r_comp.fixed_salary_amount, 0) * v_seg_days / v_month_days, 2);
        IF v_seg_net > 0 AND r_comp.bonus_rate > 0 THEN
          v_seg_pay := v_seg_pay + round(v_seg_net * r_comp.bonus_rate / 100, 2);
        END IF;
      END IF;

      v_estimated_pay := v_estimated_pay + v_seg_pay;
      IF m = v_cur_month THEN
        v_current_month_estimated_pay := v_current_month_estimated_pay + v_seg_pay;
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
    'office_voucher_revenue', v_office_vouchers,
    'total_net_revenue', v_total_net_revenue,
    'expenses_paid', v_expenses,
    'driver_pay', v_pay,
    'estimated_pay', v_estimated_pay,
    'current_month_estimated_pay', v_current_month_estimated_pay,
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
