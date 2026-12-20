-- =============================================================================
-- Migration: Fast Driver Login & Boot RPC + Reminder Scan Optimization
-- Collapses driver + vehicle + compensation lookup into a single Postgres RPC
-- and bounds the missing-receipt storage scan inside get_driver_reminders().
-- =============================================================================

-- 1. Supporting indexes for fast driver boot & recent-expense scans
CREATE INDEX IF NOT EXISTS idx_drivers_linked_auth_id
  ON public.drivers (linked_auth_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_driver_date
  ON public.expenses (driver_id, expense_date DESC);

-- 2. Single-round-trip RPC for driver portal startup (driver + vehicle + compensation)
CREATE OR REPLACE FUNCTION public.get_driver_boot_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  v_today date := public.app_today();
  v_driver public.drivers%ROWTYPE;
  v_vehicle jsonb := NULL;
  v_comp jsonb := NULL;
BEGIN
  IF v_uid IS NULL OR v_role <> 'driver' THEN
    RAISE EXCEPTION 'Driver access required' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_driver
  FROM public.drivers d
  WHERE d.linked_auth_id = v_uid
    AND d.deleted_at IS NULL
  ORDER BY d.created_at
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'driver', NULL,
      'vehicle', NULL,
      'compensation', NULL
    );
  END IF;

  IF v_driver.vehicle_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'make', v.make,
      'model', v.model,
      'plate_number', v.plate_number
    )
    INTO v_vehicle
    FROM public.vehicles v
    WHERE v.id = v_driver.vehicle_id
    LIMIT 1;

    SELECT jsonb_build_object(
      'compensation_type', dc.compensation_type,
      'commission_percentage', dc.commission_percentage,
      'fixed_salary_amount', dc.fixed_salary_amount,
      'bonus_rate', dc.bonus_rate
    )
    INTO v_comp
    FROM public.driver_compensation dc
    WHERE dc.driver_id = v_driver.id
      AND dc.vehicle_id = v_driver.vehicle_id
      AND dc.effective_from <= v_today
      AND (dc.effective_to IS NULL OR dc.effective_to > v_today)
    ORDER BY dc.effective_from DESC
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'driver', jsonb_build_object(
      'id', v_driver.id,
      'name', v_driver.name,
      'username', v_driver.username,
      'phone', v_driver.phone,
      'iqama_number', v_driver.iqama_number,
      'agreement_notes', v_driver.agreement_notes,
      'agreement_version', v_driver.agreement_version,
      'agreement_accepted_at', v_driver.agreement_accepted_at,
      'agreement_accepted_version', v_driver.agreement_accepted_version,
      'status', v_driver.status,
      'vehicle_id', v_driver.vehicle_id
    ),
    'vehicle', v_vehicle,
    'compensation', v_comp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_driver_boot_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_boot_profile() TO authenticated;

-- 3. Bound missing-receipt scan in get_driver_reminders() to last 90 days
CREATE OR REPLACE FUNCTION public.get_driver_reminders()
RETURNS TABLE (
  id text,
  code text,
  severity text,
  days_missing integer,
  last_ride_date date,
  title text,
  detail text,
  href text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_today date := public.app_today();
  v_driver_id uuid := public.my_driver_id();
  v_start_date date;
  v_last_ride date;
  v_days integer;
BEGIN
  IF v_driver_id IS NULL THEN
    RETURN;
  END IF;

  SELECT coalesce(ep.joined_on, (d.created_at AT TIME ZONE 'Asia/Riyadh')::date)
  INTO v_start_date
  FROM public.drivers d
  LEFT JOIN public.driver_employment_periods ep
    ON ep.driver_id = d.id AND ep.left_on IS NULL
  WHERE d.id = v_driver_id
    AND d.status = 'Active'
    AND (ep.id IS NULL OR ep.last_working_day IS NULL);

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT max(ds.summary_date) FILTER (WHERE ds.total_revenue > 0)
  INTO v_last_ride
  FROM public.daily_summary ds
  WHERE ds.driver_id = v_driver_id;

  IF v_start_date <= v_today - 3 AND (v_last_ride IS NULL OR v_last_ride <= v_today - 3) THEN
    v_days := (v_today - coalesce(v_last_ride, v_start_date))::integer;
    RETURN QUERY SELECT
      'driver-missing-rides'::text,
      CASE WHEN v_days >= 5 THEN 'NO_RIDES_5D' ELSE 'NO_RIDES_3D' END,
      CASE WHEN v_days >= 5 THEN 'danger' ELSE 'warning' END,
      v_days,
      v_last_ride,
      CASE
        WHEN v_days >= 5 THEN 'Urgent: ' || v_days || ' days without rides logged'
        ELSE 'Reminder: ' || v_days || ' days without rides logged'
      END,
      CASE
        WHEN v_days >= 5 THEN 'Entries older than 7 days lock automatically in the app. Log your rides now or send a correction request.'
        ELSE 'Please log your rides from the last ' || v_days || ' days before the 7-day window closes.'
      END,
      '/driver/add-ride'::text;
  END IF;

  RETURN QUERY
  SELECT
    'driver-missing-receipt:' || e.id::text,
    'MISSING_RECEIPT'::text,
    'danger'::text,
    (v_today - e.expense_date)::integer,
    e.expense_date,
    'Receipt photo missing on ' || e.category || ' expense'::text,
    'Expense of SAR ' || public._fmt_sar_amount(e.amount) || ' on ' || to_char(e.expense_date, 'DD Mon YYYY') || ' has no valid receipt photo.'::text,
    '/driver/expenses'::text
  FROM public.expenses e
  WHERE e.driver_id = v_driver_id
    AND e.expense_date >= v_today - 90
    AND e.receipt_image_url NOT LIKE '%/admin-entry'
    AND (
      nullif(trim(e.receipt_image_url), '') IS NULL
      OR e.receipt_image_url LIKE 'offline://%'
      OR (
        e.receipt_image_url ~ '^[0-9a-fA-F-]{36}/'
        AND NOT EXISTS (
          SELECT 1 FROM storage.objects o
          WHERE o.bucket_id = 'receipts' AND o.name = e.receipt_image_url
        )
      )
    )
  ORDER BY e.expense_date DESC;
END;
$$;
