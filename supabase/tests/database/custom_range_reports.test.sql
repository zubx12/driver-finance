-- =============================================================================
-- Tests for Custom Calendar Date-Range RPCs (migration 20261218000001)
-- =============================================================================

BEGIN;
SELECT plan(8);

DO $$
DECLARE
  v_admin_auth uuid := gen_random_uuid();
  v_driver_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_driver uuid;
  v_today date := public.app_today();
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin_auth, 'range-admin@example.com'),
    (v_driver_auth, 'range-driver@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Hiace', 2024, 'RNG 2026') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Range Driver', 'range_drv', v_driver_auth, 'Active', v_veh) RETURNING id INTO v_driver;

  -- Rides across 3 different dates so custom calendar window slices them accurately
  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date) VALUES
    (v_driver, v_veh, 400, 'Cash', 'Received', v_today - 20),
    (v_driver, v_veh, 500, 'Cash', 'Received', v_today - 5),
    (v_driver, v_veh, 300, 'Voucher', 'Outstanding', v_today - 2);

  INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, paid_by, receipt_image_url, expense_date) VALUES
    (v_driver, v_veh, 120, 'Fuel', 'Cash', 'driver', v_driver::text || '/' || to_char(v_today - 4, 'YYYY-MM-DD') || '/r.jpg', v_today - 4);

  PERFORM set_config('test.admin', v_admin_auth::text, true);
  PERFORM set_config('test.driver', v_driver_auth::text, true);
  PERFORM set_config('test.drv_id', v_driver::text, true);
  PERFORM set_config('test.veh_id', v_veh::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1-2: Driver cannot call admin-only custom-range RPCs
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.driver'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);

SELECT throws_ok(
  $$ SELECT public.get_driver_range_records(current_setting('test.drv_id')::uuid, public.app_today() - 7, public.app_today()) $$,
  '42501', NULL, 'Driver cannot call get_driver_range_records'
);

SELECT throws_ok(
  $$ SELECT public.get_vehicle_range_records(current_setting('test.veh_id')::uuid, public.app_today() - 7, public.app_today()) $$,
  '42501', NULL, 'Driver cannot call get_vehicle_range_records'
);

-- 3-8: Admin gets accurate custom date-range totals & ride bookings
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);

SELECT throws_ok(
  $$ SELECT public.get_driver_range_records(current_setting('test.drv_id')::uuid, public.app_today(), public.app_today() - 5) $$,
  '22023', NULL, 'Reversed start/end range is rejected'
);

SELECT is(
  ((public.get_driver_range_records(current_setting('test.drv_id')::uuid, public.app_today() - 7, public.app_today()) -> 'summary' ->> 'rides_count')::int),
  2,
  'Driver 7-day range counts only the 2 rides inside [today-7 .. today]'
);

SELECT is(
  ((public.get_driver_range_records(current_setting('test.drv_id')::uuid, public.app_today() - 7, public.app_today()) -> 'summary' ->> 'total_revenue')::numeric),
  800.00,
  'Driver 7-day range sums only the 800 revenue inside range'
);

SELECT is(
  ((public.get_vehicle_range_records(current_setting('test.veh_id')::uuid, public.app_today() - 30, public.app_today()) -> 'summary' ->> 'rides_count')::int),
  3,
  'Vehicle 30-day range includes all 3 rides'
);

SELECT is(
  ((public.get_vehicle_range_records(current_setting('test.veh_id')::uuid, public.app_today() - 30, public.app_today()) -> 'summary' ->> 'net_revenue')::numeric),
  1080.00,
  'Vehicle 30-day net revenue equals 1200 revenue minus 120 expense'
);

SELECT is(
  jsonb_array_length(public.get_vehicle_range_records(current_setting('test.veh_id')::uuid, public.app_today() - 7, public.app_today()) -> 'rides'),
  2,
  'Vehicle 7-day rides array holds the 2 matching daily booking rows'
);

SELECT * FROM finish();
ROLLBACK;
