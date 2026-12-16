-- =============================================================================
-- Tests for Driver Compliance & Reminder Alerts (migration 20261217000001)
-- Verifies:
--   1. Active drivers missing rides 3-4d -> warning, 5+d -> danger
--   2. Inactive, Leaving, and newly joined (< 3d) drivers -> excluded
--   3. Missing/empty/offline:// or missing storage.objects receipt -> flagged
--   4. Cross-role isolation: drivers cannot call get_admin_compliance_alerts()
--      and get_driver_reminders() only returns own active reminders
-- =============================================================================

BEGIN;
SELECT plan(11);

DO $$
DECLARE
  v_admin_auth uuid := gen_random_uuid();
  v_d_warn_auth uuid := gen_random_uuid();
  v_d_danger_auth uuid := gen_random_uuid();
  v_d_recent_auth uuid := gen_random_uuid();
  v_d_inactive_auth uuid := gen_random_uuid();
  v_d_leaving_auth uuid := gen_random_uuid();
  v_d_new_auth uuid := gen_random_uuid();
  v_today date := public.app_today();

  v_veh uuid;
  v_d_warn uuid;
  v_d_danger uuid;
  v_d_recent uuid;
  v_d_inactive uuid;
  v_d_leaving uuid;
  v_d_new uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin_auth, 'comp-admin@example.com'),
    (v_d_warn_auth, 'comp-warn@example.com'),
    (v_d_danger_auth, 'comp-danger@example.com'),
    (v_d_recent_auth, 'comp-recent@example.com'),
    (v_d_inactive_auth, 'comp-inactive@example.com'),
    (v_d_leaving_auth, 'comp-leaving@example.com'),
    (v_d_new_auth, 'comp-new@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Camry', 2024, 'CMP 1001')
  RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Warn Driver', 'comp_warn', v_d_warn_auth, 'Active', v_veh) RETURNING id INTO v_d_warn;
  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Danger Driver', 'comp_danger', v_d_danger_auth, 'Active', v_veh) RETURNING id INTO v_d_danger;
  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Recent Driver', 'comp_recent', v_d_recent_auth, 'Active', v_veh) RETURNING id INTO v_d_recent;
  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Inactive Driver', 'comp_inactive', v_d_inactive_auth, 'Inactive', NULL) RETURNING id INTO v_d_inactive;
  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Leaving Driver', 'comp_leaving', v_d_leaving_auth, 'Leaving', NULL) RETURNING id INTO v_d_leaving;
  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('New Driver', 'comp_new', v_d_new_auth, 'Active', v_veh) RETURNING id INTO v_d_new;

  UPDATE public.driver_employment_periods
  SET joined_on = v_today - 30
  WHERE driver_id IN (v_d_warn, v_d_danger, v_d_recent, v_d_inactive, v_d_leaving);

  UPDATE public.driver_employment_periods
  SET joined_on = v_today - 1
  WHERE driver_id = v_d_new;

  INSERT INTO public.driver_compensation (driver_id, vehicle_id, compensation_type, commission_percentage, pay_frequency, effective_from)
  VALUES
    (v_d_warn, v_veh, 'commission', 30, 'monthly', v_today - 30),
    (v_d_danger, v_veh, 'commission', 30, 'monthly', v_today - 30),
    (v_d_recent, v_veh, 'commission', 30, 'monthly', v_today - 30),
    (v_d_new, v_veh, 'commission', 30, 'monthly', v_today - 1);

  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, ride_date) VALUES
    (v_d_warn, v_veh, 200, 'Cash', v_today - 3),
    (v_d_danger, v_veh, 300, 'Cash', v_today - 6),
    (v_d_recent, v_veh, 400, 'Cash', v_today - 1),
    (v_d_inactive, v_veh, 150, 'Cash', v_today - 10),
    (v_d_leaving, v_veh, 150, 'Cash', v_today - 10);

  -- Missing storage object (<uuid>/YYYY-MM-DD/missing.jpg) for Warn Driver vs Inactive Driver
  INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, receipt_image_url, expense_date) VALUES
    (v_d_warn, v_veh, 85, 'Fuel', 'Cash', v_d_warn::text || '/' || to_char(v_today - 1, 'YYYY-MM-DD') || '/missing-receipt.jpg', v_today - 1),
    (v_d_inactive, v_veh, 90, 'Fuel', 'Cash', v_d_inactive::text || '/' || to_char(v_today - 1, 'YYYY-MM-DD') || '/inactive-missing.jpg', v_today - 1);

  -- Valid receipt in storage.objects for Recent Driver
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('receipts', v_d_recent::text || '/' || to_char(v_today - 1, 'YYYY-MM-DD') || '/valid.jpg');
  INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, receipt_image_url, expense_date) VALUES
    (v_d_recent, v_veh, 50, 'Fuel', 'Cash', v_d_recent::text || '/' || to_char(v_today - 1, 'YYYY-MM-DD') || '/valid.jpg', v_today - 1);

  PERFORM set_config('test.admin', v_admin_auth::text, true);
  PERFORM set_config('test.warn', v_d_warn_auth::text, true);
  PERFORM set_config('test.inactive', v_d_inactive_auth::text, true);
  PERFORM set_config('test.veh', v_veh::text, true);
  PERFORM set_config('test.d_warn', v_d_warn::text, true);
END $$;

-- 1-2: DB rejects empty & offline:// receipt URLs even on direct insert
SELECT throws_ok(
  $$ INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, receipt_image_url, expense_date)
     VALUES (current_setting('test.d_warn')::uuid, current_setting('test.veh')::uuid, 40, 'Fuel', 'Cash', '   ', public.app_today()) $$,
  '23514', NULL, 'Blank receipt_image_url is blocked at DB level'
);

SELECT throws_ok(
  $$ INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, receipt_image_url, expense_date)
     VALUES (current_setting('test.d_warn')::uuid, current_setting('test.veh')::uuid, 40, 'Fuel', 'Cash', 'offline://pending-1', public.app_today()) $$,
  '23514', NULL, 'offline:// placeholder receipt_image_url is blocked at DB level'
);

SET LOCAL ROLE authenticated;

-- 3-5: Non-admin driver cannot call get_admin_compliance_alerts(), sees own 3-day warning + missing receipt
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.warn'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ SELECT * FROM public.get_admin_compliance_alerts() $$,
  '42501', NULL, 'Driver is blocked from reading admin compliance alerts'
);

SELECT is(
  (SELECT severity FROM public.get_driver_reminders() WHERE code = 'NO_RIDES_3D'),
  'warning',
  'Warn driver receives NO_RIDES_3D warning reminder'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_driver_reminders() WHERE code = 'MISSING_RECEIPT'),
  1,
  'Warn driver receives own MISSING_RECEIPT danger alert'
);

-- 6: Inactive driver receives zero reminders
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.inactive'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT is(
  (SELECT count(*)::int FROM public.get_driver_reminders()),
  0,
  'Inactive driver receives zero reminders'
);

-- 7-11: Admin sees alerts strictly for Active drivers (zero Inactive, Leaving, Recent, or <3d New drivers)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);

SELECT is(
  (SELECT severity FROM public.get_admin_compliance_alerts() WHERE driver_name = 'Warn Driver' AND code = 'NO_RIDES_3D'),
  'warning',
  'Admin sees NO_RIDES_3D warning for active driver silent 3 days'
);

SELECT is(
  (SELECT severity FROM public.get_admin_compliance_alerts() WHERE driver_name = 'Danger Driver' AND code = 'NO_RIDES_5D'),
  'danger',
  'Admin sees NO_RIDES_5D danger for active driver silent 6 days'
);

SELECT is(
  (SELECT severity FROM public.get_admin_compliance_alerts() WHERE driver_name = 'Warn Driver' AND code = 'MISSING_RECEIPT'),
  'danger',
  'Admin sees MISSING_RECEIPT danger for active driver missing storage file'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_admin_compliance_alerts() WHERE driver_name IN ('Inactive Driver', 'Leaving Driver')),
  0,
  'Inactive and Leaving drivers are completely excluded from admin compliance alerts'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_admin_compliance_alerts() WHERE driver_name IN ('Recent Driver', 'New Driver')),
  0,
  'Active driver with recent rides and newly joined driver (<3d) are not falsely flagged'
);

SELECT * FROM finish();
ROLLBACK;
