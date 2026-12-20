-- =============================================================================
-- Tests for get_driver_boot_profile() RPC & bounded get_driver_reminders()
-- =============================================================================

BEGIN;
SELECT plan(5);

DO $$
DECLARE
  v_admin_auth uuid := gen_random_uuid();
  v_drv_auth uuid := gen_random_uuid();
  v_other_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_drv uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin_auth, 'boot-admin@example.com'),
    (v_drv_auth, 'boot-drv@example.com'),
    (v_other_auth, 'boot-other@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Hiace', 2025, 'BOT 111')
  RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Boot Driver', 'boot_drv', v_drv_auth, 'Active', v_veh)
  RETURNING id INTO v_drv;

  INSERT INTO public.driver_compensation (
    driver_id, vehicle_id, compensation_type, commission_percentage, pay_frequency, effective_from
  ) VALUES (
    v_drv, v_veh, 'commission', 35, 'monthly', public.app_today() - 10
  );

  PERFORM set_config('test.admin_auth', v_admin_auth::text, true);
  PERFORM set_config('test.drv_auth', v_drv_auth::text, true);
  PERFORM set_config('test.other_auth', v_other_auth::text, true);
  PERFORM set_config('test.drv', v_drv::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1: Non-driver / admin calling get_driver_boot_profile is rejected with 42501
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT throws_ok(
  $$ SELECT public.get_driver_boot_profile() $$,
  '42501', NULL, 'Admin cannot call driver-only get_driver_boot_profile()'
);

-- 2: Driver receives driver, vehicle, and active compensation in 1 RPC call
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT is(
  public.get_driver_boot_profile() -> 'driver' ->> 'username',
  'boot_drv',
  'Driver boot RPC returns own driver row'
);
SELECT is(
  public.get_driver_boot_profile() -> 'vehicle' ->> 'plate_number',
  'BOT 111',
  'Driver boot RPC returns assigned vehicle'
);
SELECT is(
  (public.get_driver_boot_profile() -> 'compensation' ->> 'commission_percentage')::numeric,
  35.00::numeric,
  'Driver boot RPC returns active compensation'
);

-- 3: Unlinked driver account gets null driver (cross-account isolation)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.other_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT is(
  public.get_driver_boot_profile() ->> 'driver',
  NULL,
  'Unlinked driver gets NULL driver instead of another driver row'
);

ROLLBACK;
