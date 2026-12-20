-- =============================================================================
-- Migration: Driver Payouts Ledger (Two-Way Running Balance & Payroll)
-- Supports paying drivers anytime (Salary, Commission Payout, Advance,
-- Expense Reimbursement, Final Clearance) with full RLS, audit logging,
-- driver acknowledgment, soft voiding, and IBAN/bank metadata.
-- =============================================================================

-- 1. Optional bank transfer metadata for bulk payroll / WPS exports
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS iban text,
  ADD COLUMN IF NOT EXISTS account_holder_name text;

-- 2. Driver payouts table (Company -> Driver money flow)
CREATE TABLE IF NOT EXISTS public.driver_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id),
  payout_date date NOT NULL,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  payout_type text NOT NULL CHECK (
    payout_type IN ('salary', 'commission', 'advance', 'reimbursement', 'final_clearance')
  ),
  method text NOT NULL CHECK (method IN ('cash', 'bank_transfer')),
  reference text,
  receipt_image_url text,
  period_month date CHECK (
    period_month IS NULL OR period_month = date_trunc('month', period_month::timestamp)::date
  ),
  notes text,
  driver_ack_status text NOT NULL DEFAULT 'recorded' CHECK (
    driver_ack_status IN ('recorded', 'acknowledged', 'disputed')
  ),
  driver_ack_at timestamptz,
  driver_ack_note text,
  voided_at timestamptz,
  voided_by uuid REFERENCES auth.users(id),
  void_reason text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_driver_payouts_driver_date
  ON public.driver_payouts (driver_id, payout_date DESC)
  WHERE voided_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_driver_payouts_month
  ON public.driver_payouts (period_month, payout_date DESC)
  WHERE voided_at IS NULL;

ALTER TABLE public.driver_payouts ENABLE ROW LEVEL SECURITY;

-- Prevents non-admins from reading/modifying other drivers' payouts
CREATE POLICY "admin_all_driver_payouts"
  ON public.driver_payouts
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Prevents driver A from viewing driver B's payout and salary records
CREATE POLICY "driver_read_own_payouts"
  ON public.driver_payouts
  FOR SELECT
  TO authenticated
  USING (
    driver_id = (SELECT public.my_driver_id())
    AND voided_at IS NULL
  );

-- Allows a driver only to acknowledge or dispute their own non-voided payout rows
CREATE POLICY "driver_ack_own_payouts"
  ON public.driver_payouts
  FOR UPDATE
  TO authenticated
  USING (
    driver_id = (SELECT public.my_driver_id())
    AND voided_at IS NULL
  )
  WITH CHECK (
    driver_id = (SELECT public.my_driver_id())
    AND voided_at IS NULL
  );

-- Guard trigger so a driver updating acknowledgment cannot alter amounts, dates, or void state
CREATE OR REPLACE FUNCTION public._driver_payout_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF NEW.driver_id IS DISTINCT FROM OLD.driver_id
       OR NEW.payout_date IS DISTINCT FROM OLD.payout_date
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.payout_type IS DISTINCT FROM OLD.payout_type
       OR NEW.method IS DISTINCT FROM OLD.method
       OR NEW.reference IS DISTINCT FROM OLD.reference
       OR NEW.receipt_image_url IS DISTINCT FROM OLD.receipt_image_url
       OR NEW.period_month IS DISTINCT FROM OLD.period_month
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
       OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
       OR NEW.void_reason IS DISTINCT FROM OLD.void_reason THEN
      RAISE EXCEPTION 'Drivers can only acknowledge or dispute payout receipt'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS driver_payouts_update_guard ON public.driver_payouts;
CREATE TRIGGER driver_payouts_update_guard
  BEFORE UPDATE ON public.driver_payouts
  FOR EACH ROW
  EXECUTE FUNCTION public._driver_payout_update_guard();

DROP TRIGGER IF EXISTS driver_payouts_audit ON public.driver_payouts;
CREATE TRIGGER driver_payouts_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.driver_payouts
  FOR EACH ROW
  EXECUTE FUNCTION public.log_audit_changes();

-- 3. Add payouts_paid to driver_settlements & update closing balance invariant safely
ALTER TABLE public.driver_settlements
  ADD COLUMN IF NOT EXISTS payouts_paid numeric(12,2) NOT NULL DEFAULT 0;

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.driver_settlements'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%handovers_confirmed%'
  LOOP
    EXECUTE format('ALTER TABLE public.driver_settlements DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.driver_settlements
  ADD CONSTRAINT driver_settlements_closing_balance_check CHECK (
    closing_balance = opening_balance + cash_collected + vouchers_collected
                      - expenses_paid - driver_pay - handovers_confirmed + payouts_paid
  );

-- 4. Admin RPCs to record and void payouts + Driver RPC to acknowledge/dispute
CREATE OR REPLACE FUNCTION public.admin_record_driver_payout(
  p_driver_id uuid,
  p_amount numeric,
  p_payout_date date DEFAULT public.app_today(),
  p_payout_type text DEFAULT 'salary',
  p_method text DEFAULT 'bank_transfer',
  p_reference text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_period_month date DEFAULT NULL,
  p_receipt_image_url text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_amt numeric(10,2) := round(coalesce(p_amount, 0), 2);
  v_period date := CASE
    WHEN p_period_month IS NULL THEN NULL
    ELSE date_trunc('month', p_period_month::timestamp)::date
  END;
BEGIN
  PERFORM public._require_admin();

  IF NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = p_driver_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF p_payout_date IS NULL OR p_payout_date > public.app_today() THEN
    RAISE EXCEPTION 'Payout date cannot be in the future' USING ERRCODE = '23514';
  END IF;

  IF p_payout_type IS NULL OR p_payout_type NOT IN ('salary', 'commission', 'advance', 'reimbursement', 'final_clearance') THEN
    RAISE EXCEPTION 'Invalid payout type' USING ERRCODE = '22023';
  END IF;

  IF p_method IS NULL OR p_method NOT IN ('cash', 'bank_transfer') THEN
    RAISE EXCEPTION 'Method must be cash or bank_transfer' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.driver_payouts (
    driver_id, payout_date, amount, payout_type, method,
    reference, receipt_image_url, period_month, notes, created_by
  ) VALUES (
    p_driver_id,
    p_payout_date,
    v_amt,
    p_payout_type,
    p_method,
    nullif(trim(coalesce(p_reference, '')), ''),
    nullif(trim(coalesce(p_receipt_image_url, '')), ''),
    v_period,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_driver_payout(uuid, numeric, date, text, text, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_driver_payout(uuid, numeric, date, text, text, text, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_void_driver_payout(
  p_payout_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._require_admin();

  IF nullif(trim(coalesce(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Provide a reason for voiding this payout' USING ERRCODE = '22023';
  END IF;

  UPDATE public.driver_payouts
  SET voided_at = now(),
      voided_by = auth.uid(),
      void_reason = trim(p_reason)
  WHERE id = p_payout_id
    AND voided_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active payout not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_void_driver_payout(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_void_driver_payout(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.driver_ack_payout(
  p_payout_id uuid,
  p_status text,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_driver_id uuid := public.my_driver_id();
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Driver session required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('acknowledged', 'disputed') THEN
    RAISE EXCEPTION 'Status must be acknowledged or disputed' USING ERRCODE = '22023';
  END IF;

  UPDATE public.driver_payouts
  SET driver_ack_status = p_status,
      driver_ack_at = now(),
      driver_ack_note = nullif(trim(coalesce(p_note, '')), '')
  WHERE id = p_payout_id
    AND driver_id = v_driver_id
    AND voided_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.driver_ack_payout(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_ack_payout(uuid, text, text) TO authenticated;

-- 5. Update get_driver_live_balance to include non-voided driver_payouts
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
  v_payouts numeric(12,2) := 0;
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

  SELECT coalesce(sum(p.amount), 0)
  INTO v_payouts
  FROM public.driver_payouts p
  WHERE p.driver_id = p_driver_id
    AND p.voided_at IS NULL
    AND p.payout_date >= v_unclosed_from
    AND p.payout_date <= v_today;

  v_total_pay := v_pay + v_estimated_pay;
  v_balance := v_opening + v_cash + v_vouchers - v_expenses - v_total_pay - v_handovers + v_payouts;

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
    'payouts_paid', v_payouts,
    'handovers_submitted_count', v_submitted_count,
    'handovers_submitted', v_submitted,
    'running_balance', v_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_driver_live_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_live_balance(uuid) TO authenticated;

-- 6. Update _settlement_compute, close_driver_settlement, get_driver_settlements,
--    get_driver_statement, and get_driver_money_history to include payouts_paid.
CREATE OR REPLACE FUNCTION public._settlement_compute(p_driver_id uuid, p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v_end date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
  v_opening numeric(12,2);
  v_cash numeric(12,2);
  v_vouchers numeric(12,2);
  v_expenses numeric(12,2);
  v_pay numeric(12,2);
  v_handovers numeric(12,2);
  v_payouts numeric(12,2);
  v_submitted_count integer;
  v_submitted numeric(12,2);
  v_disputed numeric(12,2);
  v_pay_lines jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_open_month date;
  r record;
BEGIN
  IF p_driver_id IS NULL OR p_month IS NULL THEN
    RAISE EXCEPTION 'Driver and month are required' USING ERRCODE = '22023';
  END IF;

  SELECT carried_forward INTO v_opening
  FROM driver_settlements
  WHERE driver_id = p_driver_id AND period_start < v_start
  ORDER BY period_start DESC LIMIT 1;
  v_opening := coalesce(v_opening, 0);

  SELECT coalesce(sum(amount), 0) INTO v_cash
  FROM rides
  WHERE driver_id = p_driver_id AND payment_method = 'Cash' AND payment_status <> 'Cancelled'
    AND ride_date >= v_start AND ride_date < v_end;

  SELECT coalesce(sum(amount), 0) INTO v_vouchers
  FROM rides
  WHERE driver_id = p_driver_id AND payment_method = 'Voucher'
    AND payment_status = 'Collected' AND collected_by_role = 'driver'
    AND (collected_at AT TIME ZONE 'Asia/Riyadh')::date >= v_start
    AND (collected_at AT TIME ZONE 'Asia/Riyadh')::date < v_end;

  SELECT coalesce(sum(amount), 0) INTO v_expenses
  FROM expenses
  WHERE driver_id = p_driver_id AND paid_by = 'driver'
    AND expense_date >= v_start AND expense_date < v_end;

  SELECT coalesce(sum(amount) FILTER (WHERE status = 'confirmed'), 0),
         count(*) FILTER (WHERE status = 'submitted'),
         coalesce(sum(amount) FILTER (WHERE status = 'submitted'), 0),
         coalesce(sum(amount) FILTER (WHERE status = 'disputed'), 0)
    INTO v_handovers, v_submitted_count, v_submitted, v_disputed
  FROM cash_handovers
  WHERE driver_id = p_driver_id AND handover_date >= v_start AND handover_date < v_end;

  SELECT coalesce(sum(amount), 0) INTO v_payouts
  FROM driver_payouts
  WHERE driver_id = p_driver_id
    AND voided_at IS NULL
    AND payout_date >= v_start AND payout_date < v_end;

  SELECT coalesce(sum(pay) FILTER (WHERE status = 'finalized'), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'vehicle_id', vehicle_id, 'vehicle', plate_number, 'calculation_id', calculation_id,
           'status', status, 'driver_pay', pay) ORDER BY plate_number), '[]'::jsonb)
    INTO v_pay, v_pay_lines
  FROM (
    SELECT sc.vehicle_id, v.plate_number, sc.id AS calculation_id, sc.status, sum(d.driver_pay_amount) AS pay
    FROM driver_pay_calculations d
    JOIN salary_calculations sc ON sc.id = d.calculation_id
    JOIN vehicles v ON v.id = sc.vehicle_id
    WHERE d.driver_id = p_driver_id AND sc.period_start = v_start
    GROUP BY sc.vehicle_id, v.plate_number, sc.id, sc.status
  ) p;

  IF v_end > public.app_today() THEN
    v_blockers := v_blockers || to_jsonb('The month has not ended yet'::text);
  END IF;

  FOR r IN
    SELECT DISTINCT v.plate_number
    FROM (
      SELECT vehicle_id FROM rides
      WHERE driver_id = p_driver_id AND ride_date >= v_start AND ride_date < v_end
      UNION
      SELECT vehicle_id FROM expenses
      WHERE driver_id = p_driver_id AND vehicle_id IS NOT NULL AND expense_date >= v_start AND expense_date < v_end
      UNION
      SELECT sc.vehicle_id FROM driver_pay_calculations d
      JOIN salary_calculations sc ON sc.id = d.calculation_id
      WHERE d.driver_id = p_driver_id AND sc.period_start = v_start
    ) used
    JOIN vehicles v ON v.id = used.vehicle_id
    WHERE NOT EXISTS (
      SELECT 1 FROM salary_calculations sc
      WHERE sc.vehicle_id = used.vehicle_id AND sc.period_start = v_start AND sc.status = 'finalized'
    )
    ORDER BY v.plate_number
  LOOP
    v_blockers := v_blockers || to_jsonb(format('The payout for %s is not finalized', r.plate_number));
  END LOOP;

  IF v_submitted_count > 0 THEN
    v_blockers := v_blockers || to_jsonb(format('%s cash handover(s) waiting for the office to confirm', v_submitted_count));
  END IF;

  SELECT min(m) INTO v_open_month
  FROM (
    SELECT date_trunc('month', ride_date::timestamp)::date AS m FROM rides
    WHERE driver_id = p_driver_id AND ride_date < v_start
      AND (payment_method = 'Cash' OR collected_by_role = 'driver')
    UNION
    SELECT date_trunc('month', (collected_at AT TIME ZONE 'Asia/Riyadh'))::date FROM rides
    WHERE driver_id = p_driver_id AND collected_by_role = 'driver'
      AND (collected_at AT TIME ZONE 'Asia/Riyadh')::date < v_start
    UNION
    SELECT date_trunc('month', expense_date::timestamp)::date FROM expenses
    WHERE driver_id = p_driver_id AND paid_by = 'driver' AND expense_date < v_start
    UNION
    SELECT date_trunc('month', handover_date::timestamp)::date FROM cash_handovers
    WHERE driver_id = p_driver_id AND handover_date < v_start
    UNION
    SELECT date_trunc('month', payout_date::timestamp)::date FROM driver_payouts
    WHERE driver_id = p_driver_id AND voided_at IS NULL AND payout_date < v_start
    UNION
    SELECT sc.period_start FROM driver_pay_calculations d
    JOIN salary_calculations sc ON sc.id = d.calculation_id
    WHERE d.driver_id = p_driver_id AND sc.period_start < v_start
  ) months
  WHERE NOT EXISTS (SELECT 1 FROM driver_settlements s WHERE s.driver_id = p_driver_id AND s.period_start = months.m);
  IF v_open_month IS NOT NULL THEN
    v_blockers := v_blockers || to_jsonb(format('%s must be settled first', to_char(v_open_month, 'FMMonth YYYY')));
  END IF;

  RETURN jsonb_build_object(
    'driver_id', p_driver_id,
    'period_start', v_start,
    'period_end', v_end - 1,
    'opening_balance', v_opening,
    'cash_collected', v_cash,
    'vouchers_collected', v_vouchers,
    'expenses_paid', v_expenses,
    'driver_pay', v_pay,
    'handovers_confirmed', v_handovers,
    'payouts_paid', v_payouts,
    'closing_balance', v_opening + v_cash + v_vouchers - v_expenses - v_pay - v_handovers + v_payouts,
    'handovers_submitted', v_submitted,
    'handovers_submitted_count', v_submitted_count,
    'handovers_disputed', v_disputed,
    'pay_lines', v_pay_lines,
    'blockers', v_blockers
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.close_driver_settlement(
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
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start date := date_trunc('month', p_month::timestamp)::date;
  v jsonb;
  v_closing numeric(12,2);
  v_paid numeric(12,2) := round(coalesce(p_settled_amount, 0), 2);
  v_write_off numeric(12,2) := round(coalesce(p_write_off, 0), 2);
  v_status text;
BEGIN
  PERFORM public._require_admin();

  SELECT status INTO v_status FROM drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM driver_settlements WHERE driver_id = p_driver_id AND period_start = v_start) THEN
    RAISE EXCEPTION '% is already settled for this driver', to_char(v_start, 'FMMonth YYYY') USING ERRCODE = '22023';
  END IF;

  v := public._settlement_compute(p_driver_id, v_start);
  IF jsonb_array_length(v -> 'blockers') > 0 THEN
    RAISE EXCEPTION 'Cannot settle yet: %',
      (SELECT string_agg(b, '; ') FROM jsonb_array_elements_text(v -> 'blockers') b)
      USING ERRCODE = '55000';
  END IF;

  v_closing := (v ->> 'closing_balance')::numeric;
  IF v_paid < 0 OR v_write_off < 0 OR v_paid + v_write_off > abs(v_closing) THEN
    RAISE EXCEPTION 'The amount paid now plus any write-off must be between 0 and %', abs(v_closing) USING ERRCODE = '22023';
  END IF;
  IF v_paid > 0 AND (p_method IS NULL OR p_method NOT IN ('cash', 'bank_transfer')) THEN
    RAISE EXCEPTION 'Choose how it was paid (cash or bank transfer)' USING ERRCODE = '22023';
  END IF;
  IF v_write_off > 0 THEN
    IF v_status IS DISTINCT FROM 'Leaving' THEN
      RAISE EXCEPTION 'A balance can only be written off in the final settlement of a driver who is leaving' USING ERRCODE = '22023';
    END IF;
    IF nullif(trim(coalesce(p_write_off_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Give the reason for the write-off' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO driver_settlements (
    driver_id, period_start, opening_balance, cash_collected, vouchers_collected,
    expenses_paid, driver_pay, handovers_confirmed, payouts_paid, closing_balance,
    settled_amount, written_off, write_off_reason, carried_forward,
    settle_method, settle_reference, note, details, closed_by
  ) VALUES (
    p_driver_id, v_start, (v ->> 'opening_balance')::numeric, (v ->> 'cash_collected')::numeric,
    (v ->> 'vouchers_collected')::numeric, (v ->> 'expenses_paid')::numeric, (v ->> 'driver_pay')::numeric,
    (v ->> 'handovers_confirmed')::numeric, (v ->> 'payouts_paid')::numeric, v_closing,
    v_paid, v_write_off, CASE WHEN v_write_off > 0 THEN trim(p_write_off_reason) END,
    v_closing - sign(v_closing) * (v_paid + v_write_off),
    CASE WHEN v_paid > 0 THEN p_method END,
    nullif(trim(coalesce(p_reference, '')), ''),
    nullif(trim(coalesce(p_note, '')), ''),
    v, auth.uid()
  );

  RETURN public.get_driver_settlement(p_driver_id, v_start);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_driver_settlements(p_month date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows jsonb := '[]'::jsonb;
  v jsonb;
  d record;
BEGIN
  PERFORM public._require_admin();
  FOR d IN SELECT id FROM drivers ORDER BY name LOOP
    v := public.get_driver_settlement(d.id, p_month);
    IF v ->> 'status' = 'closed'
       OR (v ->> 'opening_balance')::numeric <> 0
       OR (v ->> 'cash_collected')::numeric <> 0
       OR (v ->> 'vouchers_collected')::numeric <> 0
       OR (v ->> 'expenses_paid')::numeric <> 0
       OR (v ->> 'driver_pay')::numeric <> 0
       OR (v ->> 'handovers_confirmed')::numeric <> 0
       OR coalesce((v ->> 'payouts_paid')::numeric, 0) <> 0
       OR (v ->> 'handovers_submitted_count')::int > 0
       OR jsonb_array_length(v -> 'pay_lines') > 0 THEN
      v_rows := v_rows || v;
    END IF;
  END LOOP;
  RETURN v_rows;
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
        'amount', r.amount) ORDER BY r.ride_date, r.created_at), '[]'::jsonb)
      FROM rides r LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.driver_id = p_driver_id AND r.payment_method = 'Cash' AND r.payment_status <> 'Cancelled'
        AND r.ride_date >= v_start AND r.ride_date < v_end),
    'vouchers_collected', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'ride_date', r.ride_date, 'collected_on', (r.collected_at AT TIME ZONE 'Asia/Riyadh')::date,
        'vehicle', v.plate_number,
        'payer', coalesce(py.name, nullif(trim(r.payer_name), '')),
        'reference', r.reference, 'route', r.route, 'notes', r.notes, 'amount', r.amount)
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
        'from', CASE WHEN e.payment_method = 'Cash' THEN 'cash in hand' ELSE 'own money' END)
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

CREATE OR REPLACE FUNCTION public.get_driver_money_history(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._require_admin();
  IF NOT EXISTS (SELECT 1 FROM drivers WHERE id = p_driver_id) THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'settlements', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'month', to_char(s.period_start, 'YYYY-MM'),
        'opening_balance', s.opening_balance, 'cash_collected', s.cash_collected,
        'vouchers_collected', s.vouchers_collected, 'expenses_paid', s.expenses_paid,
        'driver_pay', s.driver_pay, 'handovers_confirmed', s.handovers_confirmed,
        'payouts_paid', s.payouts_paid,
        'closing_balance', s.closing_balance, 'settled_amount', s.settled_amount,
        'written_off', s.written_off, 'write_off_reason', s.write_off_reason,
        'carried_forward', s.carried_forward, 'settle_method', s.settle_method,
        'settle_reference', s.settle_reference, 'note', s.note, 'closed_at', s.closed_at)
        ORDER BY s.period_start DESC), '[]'::jsonb)
      FROM driver_settlements s WHERE s.driver_id = p_driver_id),
    'pay', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'month', to_char(sc.period_start, 'YYYY-MM'), 'vehicle', v.plate_number, 'status', sc.status,
        'type', d.compensation_type, 'commission_percentage', d.commission_percentage,
        'fixed_salary_amount', d.fixed_salary_amount, 'bonus_rate', d.bonus_rate,
        'days_applied', d.days_applied, 'base_net', d.base_net,
        'commission_amount', d.commission_amount, 'salary_amount', d.salary_amount,
        'bonus_amount', d.bonus_amount, 'amount', d.driver_pay_amount)
        ORDER BY sc.period_start DESC, v.plate_number), '[]'::jsonb)
      FROM driver_pay_calculations d
      JOIN salary_calculations sc ON sc.id = d.calculation_id
      JOIN vehicles v ON v.id = sc.vehicle_id
      WHERE d.driver_id = p_driver_id),
    'pay_terms', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'vehicle', v.plate_number, 'type', dc.compensation_type,
        'commission_percentage', dc.commission_percentage, 'fixed_salary_amount', dc.fixed_salary_amount,
        'bonus_rate', dc.bonus_rate, 'from', dc.effective_from, 'to', dc.effective_to)
        ORDER BY dc.effective_from DESC), '[]'::jsonb)
      FROM driver_compensation dc LEFT JOIN vehicles v ON v.id = dc.vehicle_id
      WHERE dc.driver_id = p_driver_id),
    'payouts', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'date', p.payout_date, 'amount', p.amount, 'payout_type', p.payout_type,
        'method', p.method, 'reference', p.reference, 'notes', p.notes,
        'driver_ack_status', p.driver_ack_status, 'voided_at', p.voided_at)
        ORDER BY p.payout_date DESC, p.created_at DESC), '[]'::jsonb)
      FROM driver_payouts p
      WHERE p.driver_id = p_driver_id)
  );
END;
$$;
