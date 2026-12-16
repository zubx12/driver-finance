-- =============================================================================
-- Driver Iqama ID, Phone Onboarding, & First-Login Driver Agreement
-- =============================================================================

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS iqama_number text,
  ADD COLUMN IF NOT EXISTS iqama_expiry date,
  ADD COLUMN IF NOT EXISTS agreement_notes text,
  ADD COLUMN IF NOT EXISTS agreement_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS agreement_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS agreement_accepted_version integer;

CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_iqama_unique
  ON public.drivers (iqama_number)
  WHERE iqama_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_drivers_iqama_lookup
  ON public.drivers (iqama_number)
  WHERE iqama_number IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS idx_drivers_iqama_trgm
      ON public.drivers USING gin (iqama_number gin_trgm_ops);
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm iqama index skipped: %', SQLERRM;
END
$$;

-- Include Iqama ID & agreement fields in get_driver_profile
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

-- Driver first-login agreement acceptance (strictly scoped to caller's own driver row)
CREATE OR REPLACE FUNCTION public.accept_driver_agreement(p_version integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_driver_id uuid := public.my_driver_id();
  v_accepted_at timestamptz := now();
  v_version integer;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only an active driver account can accept this agreement' USING ERRCODE = '42501';
  END IF;

  UPDATE public.drivers
  SET
    agreement_accepted_at = v_accepted_at,
    agreement_accepted_version = coalesce(p_version, agreement_version),
    updated_at = v_accepted_at
  WHERE id = v_driver_id
  RETURNING agreement_accepted_version INTO v_version;

  RETURN jsonb_build_object(
    'driver_id', v_driver_id,
    'accepted_at', v_accepted_at,
    'accepted_version', v_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_driver_agreement(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_driver_agreement(integer) TO authenticated;
