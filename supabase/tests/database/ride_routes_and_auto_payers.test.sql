-- =============================================================================
-- Tests for Ride Routes + Auto-Resolve Driver-Added Voucher Payers (20261221000001)
-- =============================================================================

BEGIN;
SELECT plan(8);

DO $$
DECLARE
  v_admin_auth uuid := gen_random_uuid();
  v_driver1_auth uuid := gen_random_uuid();
  v_driver2_auth uuid := gen_random_uuid();
  v_veh1 uuid;
  v_veh2 uuid;
  v_drv1 uuid;
  v_drv2 uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin_auth, 'payer-admin@example.com'),
    (v_driver1_auth, 'payer-drv1@example.com'),
    (v_driver2_auth, 'payer-drv2@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number) VALUES
    ('Toyota', 'Hiace', 2024, 'PAY 1001'),
    ('Hyundai', 'Staria', 2024, 'PAY 1002');
  SELECT id INTO v_veh1 FROM public.vehicles WHERE plate_number = 'PAY 1001';
  SELECT id INTO v_veh2 FROM public.vehicles WHERE plate_number = 'PAY 1002';

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id) VALUES
    ('Driver One', 'payer_drv1', v_driver1_auth, 'Active', v_veh1),
    ('Driver Two', 'payer_drv2', v_driver2_auth, 'Active', v_veh2);
  SELECT id INTO v_drv1 FROM public.drivers WHERE username = 'payer_drv1';
  SELECT id INTO v_drv2 FROM public.drivers WHERE username = 'payer_drv2';

  PERFORM set_config('test.admin', v_admin_auth::text, true);
  PERFORM set_config('test.drv1_auth', v_driver1_auth::text, true);
  PERFORM set_config('test.drv2_auth', v_driver2_auth::text, true);
  PERFORM set_config('test.drv1', v_drv1::text, true);
  PERFORM set_config('test.drv2', v_drv2::text, true);
  PERFORM set_config('test.veh1', v_veh1::text, true);
  PERFORM set_config('test.veh2', v_veh2::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1-3: Driver inserts a voucher ride with payer_id = NULL, payer_name = 'New Travel Co', and route
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);

INSERT INTO public.rides (id, driver_id, vehicle_id, amount, payment_method, payment_status, ride_date, reference, route, notes, payer_id, payer_name)
VALUES (
  '11111111-1111-4111-8111-111111111101',
  current_setting('test.drv1')::uuid,
  current_setting('test.veh1')::uuid,
  500,
  'Voucher',
  'Outstanding',
  public.app_today(),
  '345',
  '  Jeddah → Makkah  ',
  ' 2 passengers ',
  NULL,
  'New Travel Co'
);

SELECT ok(
  (SELECT payer_id IS NOT NULL FROM public.rides WHERE id = '11111111-1111-4111-8111-111111111101'),
  'Auto-resolves and sets payer_id when driver enters a new payer_name'
);

SELECT is(
  (SELECT p.name FROM public.rides r JOIN public.payers p ON p.id = r.payer_id WHERE r.id = '11111111-1111-4111-8111-111111111101'),
  'New Travel Co',
  'Creates Active payer row matching driver-typed name'
);

-- 4: Second driver enters the same payer with messy casing/spaces -> reuses existing payer row (no duplicate)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv2_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);

INSERT INTO public.rides (id, driver_id, vehicle_id, amount, payment_method, payment_status, ride_date, payer_id, payer_name)
VALUES (
  '11111111-1111-4111-8111-111111111102',
  current_setting('test.drv2')::uuid,
  current_setting('test.veh2')::uuid,
  250,
  'Voucher',
  'Outstanding',
  public.app_today(),
  NULL,
  '  new   travel   co '
);

SELECT is(
  (SELECT count(*)::int FROM public.payers WHERE lower(name) = 'new travel co'),
  1,
  'Deduplicates case/whitespace variants of driver-added payer names'
);

SELECT is(
  (SELECT payer_id FROM public.rides WHERE id = '11111111-1111-4111-8111-111111111102'),
  (SELECT id FROM public.payers WHERE lower(name) = 'new travel co' LIMIT 1),
  'Second ride reuses the exact same payer_id'
);

-- 5: Cross-account RLS isolation holds — driver 2 cannot read driver 1 ride
SELECT is(
  (SELECT count(*)::int FROM public.rides WHERE id = '11111111-1111-4111-8111-111111111101'),
  0,
  'Driver 2 cannot see Driver 1 ride'
);

-- 6-8: Admin range RPCs return resolved payer_name, trimmed route, and notes
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);

SELECT is(
  (public.get_driver_range_records(current_setting('test.drv1')::uuid, public.app_today(), public.app_today()) -> 'rides' -> 0 ->> 'payer_name'),
  'New Travel Co',
  'get_driver_range_records returns resolved payer_name'
);

SELECT is(
  (public.get_driver_range_records(current_setting('test.drv1')::uuid, public.app_today(), public.app_today()) -> 'rides' -> 0 ->> 'route'),
  'Jeddah → Makkah',
  'get_driver_range_records returns trimmed route'
);

SELECT is(
  (public.get_vehicle_range_records(current_setting('test.veh1')::uuid, public.app_today(), public.app_today()) -> 'rides' -> 0 ->> 'notes'),
  '2 passengers',
  'get_vehicle_range_records returns trimmed notes'
);

SELECT * FROM finish();
ROLLBACK;
