-- =============================================================================
-- Driver Compliance & Reminder Alerts (Admin + Driver)
-- =============================================================================
-- 1. Tightens expenses.receipt_image_url to forbid blank/whitespace and
--    unsynced placeholder URLs at the database level.
-- 2. Adds get_admin_compliance_alerts(): surfaces 3+ day missing rides
--    (Reminder at 3-4 days, Danger at 5+ days), invalid/missing receipts,
--    stale unreviewed driver/company expenses, and missing pay terms -- strictly
--    excluding Inactive, Suspended, Leaving, and Left drivers.
-- 3. Adds get_driver_reminders(): returns only the signed-in active driver's
--    own 3+ day ride reminders and missing-receipt alerts.
-- =============================================================================

-- 1. Enforce non-empty, non-placeholder receipt URLs on all new/updated rows (NOT VALID avoids blocking deployment if legacy rows exist; get_admin_compliance_alerts() flags any existing bad rows)
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_receipt_nonempty;
ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_receipt_nonempty
  CHECK (
    nullif(trim(receipt_image_url), '') IS NOT NULL
    AND receipt_image_url NOT LIKE 'offline://%'
  ) NOT VALID;

-- 2. Admin-only compliance & reminder alerts RPC (uses daily_summary, not raw rides scan)
CREATE OR REPLACE FUNCTION public.get_admin_compliance_alerts()
RETURNS TABLE (
  id text,
  code text,
  severity text,
  driver_id uuid,
  driver_name text,
  driver_code text,
  vehicle_plate text,
  days_missing integer,
  last_ride_date date,
  title text,
  detail text,
  href text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_today date := public.app_today();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH active_drivers AS (
    -- Strictly exclude Inactive, Suspended, Leaving, Left, or closing employment drivers
    SELECT
      d.id,
      d.name,
      d.driver_code,
      d.vehicle_id,
      v.plate_number,
      coalesce(ep.joined_on, (d.created_at AT TIME ZONE 'Asia/Riyadh')::date) AS start_date
    FROM public.drivers d
    LEFT JOIN public.vehicles v ON v.id = d.vehicle_id
    LEFT JOIN public.driver_employment_periods ep
      ON ep.driver_id = d.id AND ep.left_on IS NULL
    WHERE d.status = 'Active'
      AND (ep.id IS NULL OR ep.last_working_day IS NULL)
  ),
  driver_last_rides AS (
    SELECT
      ds.driver_id,
      max(ds.summary_date) FILTER (WHERE ds.total_revenue > 0) AS last_ride_date
    FROM public.daily_summary ds
    GROUP BY ds.driver_id
  ),
  ride_alerts AS (
    SELECT
      'missing-rides:' || ad.id::text AS id,
      CASE
        WHEN (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer >= 5 THEN 'NO_RIDES_5D'
        ELSE 'NO_RIDES_3D'
      END AS code,
      CASE
        WHEN (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer >= 5 THEN 'danger'
        ELSE 'warning'
      END AS severity,
      ad.id AS driver_id,
      ad.name AS driver_name,
      ad.driver_code,
      ad.plate_number AS vehicle_plate,
      (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer AS days_missing,
      dlr.last_ride_date,
      CASE
        WHEN (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer >= 5
          THEN 'Danger: ' || (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer || ' days with no rides'
        ELSE 'Reminder: ' || (v_today - coalesce(dlr.last_ride_date, ad.start_date))::integer || ' days with no rides'
      END AS title,
      CASE
        WHEN dlr.last_ride_date IS NULL
          THEN 'No rides logged since joining (' || to_char(ad.start_date, 'DD Mon YYYY') || ')'
        ELSE 'Last ride logged on ' || to_char(dlr.last_ride_date, 'DD Mon YYYY')
      END AS detail,
      '/admin/drivers/' || ad.id::text AS href,
      (coalesce(dlr.last_ride_date, ad.start_date)::timestamp AT TIME ZONE 'Asia/Riyadh') AS created_at
    FROM active_drivers ad
    LEFT JOIN driver_last_rides dlr ON dlr.driver_id = ad.id
    WHERE ad.start_date <= v_today - 3
      AND (dlr.last_ride_date IS NULL OR dlr.last_ride_date <= v_today - 3)
  ),
  receipt_alerts AS (
    SELECT
      'missing-receipt:' || e.id::text AS id,
      'MISSING_RECEIPT'::text AS code,
      'danger'::text AS severity,
      ad.id AS driver_id,
      ad.name AS driver_name,
      ad.driver_code,
      ad.plate_number AS vehicle_plate,
      (v_today - e.expense_date)::integer AS days_missing,
      e.expense_date AS last_ride_date,
      'Missing receipt photo on expense'::text AS title,
      e.category || ' · SAR ' || to_char(e.amount, 'FM999,999,990.00') || ' on ' || to_char(e.expense_date, 'DD Mon YYYY') AS detail,
      '/admin/drivers/' || ad.id::text AS href,
      e.created_at
    FROM public.expenses e
    JOIN active_drivers ad ON ad.id = e.driver_id
    WHERE nullif(trim(e.receipt_image_url), '') IS NULL
       OR e.receipt_image_url LIKE 'offline://%'
       OR (
         e.receipt_image_url ~ '^[0-9a-fA-F-]{36}/'
         AND NOT EXISTS (
           SELECT 1 FROM storage.objects o
           WHERE o.bucket_id = 'receipts' AND o.name = e.receipt_image_url
         )
       )
  ),
  unreviewed_expense_alerts AS (
    SELECT
      'unreviewed-expense:' || e.id::text AS id,
      'PENDING_EXPENSE_REVIEW'::text AS code,
      'warning'::text AS severity,
      ad.id AS driver_id,
      ad.name AS driver_name,
      ad.driver_code,
      ad.plate_number AS vehicle_plate,
      (v_today - e.expense_date)::integer AS days_missing,
      e.expense_date AS last_ride_date,
      'Unreviewed expense awaiting allocation'::text AS title,
      e.category || ' (' || e.allocation || ') · SAR ' || to_char(e.amount, 'FM999,999,990.00') AS detail,
      '/admin/inbox?tab=expenses'::text AS href,
      e.created_at
    FROM public.expenses e
    JOIN active_drivers ad ON ad.id = e.driver_id
    WHERE e.review_status = 'unreviewed'
      AND e.allocation <> 'Vehicle'
      AND e.expense_date <= v_today - 3
  ),
  pay_term_alerts AS (
    SELECT
      'missing-pay:' || ad.id::text AS id,
      'MISSING_PAY_TERMS'::text AS code,
      'warning'::text AS severity,
      ad.id AS driver_id,
      ad.name AS driver_name,
      ad.driver_code,
      ad.plate_number AS vehicle_plate,
      NULL::integer AS days_missing,
      NULL::date AS last_ride_date,
      'Pay terms not configured'::text AS title,
      'Assigned to ' || coalesce(ad.plate_number, 'vehicle') || ' without active commission or salary terms' AS detail,
      '/admin/vehicles/' || ad.vehicle_id::text || '/setup' AS href,
      now() AS created_at
    FROM active_drivers ad
    WHERE ad.vehicle_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.driver_compensation dc
        WHERE dc.driver_id = ad.id
          AND dc.vehicle_id = ad.vehicle_id
          AND dc.effective_from <= v_today
          AND (dc.effective_to IS NULL OR dc.effective_to > v_today)
      )
  ),
  combined AS (
    SELECT * FROM ride_alerts
    UNION ALL
    SELECT * FROM receipt_alerts
    UNION ALL
    SELECT * FROM unreviewed_expense_alerts
    UNION ALL
    SELECT * FROM pay_term_alerts
  )
  SELECT
    c.id, c.code, c.severity, c.driver_id, c.driver_name, c.driver_code,
    c.vehicle_plate, c.days_missing, c.last_ride_date, c.title, c.detail, c.href, c.created_at
  FROM combined c
  ORDER BY
    CASE c.severity WHEN 'danger' THEN 0 ELSE 1 END,
    c.days_missing DESC NULLS LAST,
    c.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_compliance_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_compliance_alerts() TO authenticated;

-- 3. Driver-scoped reminders RPC (only returns reminders for the signed-in Active driver)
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

  -- Strictly exclude Inactive / Suspended / Leaving / Left drivers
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
    'Expense of SAR ' || to_char(e.amount, 'FM999,999,990.00') || ' on ' || to_char(e.expense_date, 'DD Mon YYYY') || ' has no valid receipt photo.'::text,
    '/driver/expenses'::text
  FROM public.expenses e
  WHERE e.driver_id = v_driver_id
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

REVOKE ALL ON FUNCTION public.get_driver_reminders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_reminders() TO authenticated;
