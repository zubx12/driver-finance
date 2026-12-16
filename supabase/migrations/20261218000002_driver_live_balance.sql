-- =============================================================================
-- Live "All-Time / Till Now" Driver Running Balance RPC
-- =============================================================================
-- Computes a driver's cumulative balance up to app_today() without waiting for
-- every prior open month to be closed at Month End:
--
--   running_balance =
--       last_closed.carried_forward (or 0 if no month closed yet)
--     + cash rides collected in all unclosed months up to today
--     + vouchers collected in cash by driver in all unclosed months up to today
--     - driver-paid expenses in all unclosed months up to today
--     - finalized driver pay in all unclosed months up to today
--     - confirmed cash handovers in all unclosed months up to today
--
-- > 0: driver owes the company/office
-- < 0: company/office owes the driver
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
  v_last_closed_start date;
  v_opening numeric(12,2) := 0;
  v_unclosed_from date;
  v_cash numeric(12,2) := 0;
  v_vouchers numeric(12,2) := 0;
  v_expenses numeric(12,2) := 0;
  v_pay numeric(12,2) := 0;
  v_draft_pay numeric(12,2) := 0;
  v_handovers numeric(12,2) := 0;
  v_submitted_count integer := 0;
  v_submitted numeric(12,2) := 0;
  v_balance numeric(12,2) := 0;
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

  SELECT
    coalesce(sum(h.amount) FILTER (WHERE h.status = 'confirmed'), 0),
    count(*) FILTER (WHERE h.status = 'submitted')::integer,
    coalesce(sum(h.amount) FILTER (WHERE h.status = 'submitted'), 0)
  INTO v_handovers, v_submitted_count, v_submitted
  FROM public.cash_handovers h
  WHERE h.driver_id = p_driver_id
    AND h.handover_date >= v_unclosed_from
    AND h.handover_date <= v_today;

  v_balance := v_opening + v_cash + v_vouchers - v_expenses - v_pay - v_handovers;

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
