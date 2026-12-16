-- =============================================================================
-- Tests for get_vehicle_driver_history (migration 20261220000003)
-- =============================================================================

BEGIN;
SELECT plan(5);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_d1_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_d1 uuid;
  v_d2 uuid;
  v_today date := public.app_today();
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'vhist-admin@example.com'),
    (v_d1_auth, 'vhist-d1@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Hiace', 2024, 'VHIST 99') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status) VALUES
    ('Previous Leaving Driver', 'vhist_d1', v_d1_auth, 'Active'),
    ('Current Driver', 'vhist_d2', NULL, 'Active');

  SELECT id INTO v_d1 FROM public.drivers WHERE username = 'vhist_d1';
  SELECT id INTO v_d2 FROM public.drivers WHERE username = 'vhist_d2';

  UPDATE public.driver_employment_periods SET joined_on = v_today - 20 WHERE driver_id = v_d1;

  -- Admin assigns d1 15 days ago, records 500 cash ride, starts leaving 2 days ago, then assigns d2
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
  PERFORM public.assign_driver(v_veh, v_d1, v_today - 15);

  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date)
  VALUES (v_d1, v_veh, 500, 'Cash', 'Received', v_today - 5);

  PERFORM public.start_driver_leaving(v_d1, v_today - 2, 'Resigned');
  PERFORM public.assign_driver(v_veh, v_d2, v_today - 1);

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.d1_auth', v_d1_auth::text, true);
  PERFORM set_config('test.veh', v_veh::text, true);
  PERFORM set_config('test.d1', v_d1::text, true);
  PERFORM set_config('test.d2', v_d2::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1: Non-admin (driver) cannot read get_vehicle_driver_history
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ SELECT * FROM public.get_vehicle_driver_history(current_setting('test.veh')::uuid) $$,
  '42501', NULL, 'Driver cannot call get_vehicle_driver_history'
);

-- 2-5: Admin sees both current driver and previous leaving driver with exact unpaid dues
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT is(
  (SELECT count(*) FROM public.get_vehicle_driver_history(current_setting('test.veh')::uuid)),
  2::bigint,
  'Vehicle history lists both current and previous driver'
);
SELECT is(
  (SELECT driver_status FROM public.get_vehicle_driver_history(current_setting('test.veh')::uuid) WHERE driver_id = current_setting('test.d1')::uuid),
  'Leaving',
  'Previous driver shows Leaving status in vehicle history'
);
SELECT is(
  (SELECT running_balance FROM public.get_vehicle_driver_history(current_setting('test.veh')::uuid) WHERE driver_id = current_setting('test.d1')::uuid),
  500.00::numeric,
  'Previous driver unpaid balance (SAR 500) is surfaced in vehicle history'
);
SELECT is(
  (SELECT driver_id FROM public.get_vehicle_driver_history(current_setting('test.veh')::uuid) LIMIT 1),
  current_setting('test.d2')::uuid,
  'Current assigned driver appears first'
);

SELECT finish();
ROLLBACK;
