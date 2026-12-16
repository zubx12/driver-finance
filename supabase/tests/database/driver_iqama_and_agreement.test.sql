-- =============================================================================
-- Tests for Iqama ID, unique index & accept_driver_agreement RPC (20261220000004)
-- =============================================================================

BEGIN;
SELECT plan(6);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_d1_auth uuid := gen_random_uuid();
  v_d2_auth uuid := gen_random_uuid();
  v_d1 uuid;
  v_d2 uuid;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'agree-admin@example.com'),
    (v_d1_auth, 'agree-d1@example.com'),
    (v_d2_auth, 'agree-d2@example.com');

  INSERT INTO public.drivers (name, username, linked_auth_id, status, iqama_number, phone, agreement_notes)
  VALUES
    ('Agree Driver 1', 'agree_d1', v_d1_auth, 'Active', '2456789012', '+966501112233', 'Daily handover required'),
    ('Agree Driver 2', 'agree_d2', v_d2_auth, 'Active', NULL, NULL, NULL);

  SELECT id INTO v_d1 FROM public.drivers WHERE username = 'agree_d1';
  SELECT id INTO v_d2 FROM public.drivers WHERE username = 'agree_d2';

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.d1_auth', v_d1_auth::text, true);
  PERFORM set_config('test.d2_auth', v_d2_auth::text, true);
  PERFORM set_config('test.d1', v_d1::text, true);
  PERFORM set_config('test.d2', v_d2::text, true);
END $$;

-- 1: Duplicate Iqama number is rejected
SELECT throws_ok(
  $$ INSERT INTO public.drivers (name, username, status, iqama_number) VALUES ('Dup Iqama', 'dup_iq', 'Active', '2456789012') $$,
  '23505', NULL, 'Duplicate Iqama number is rejected'
);

SET LOCAL ROLE authenticated;

-- 2: Driver cannot directly update drivers table via RLS
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
WITH updated AS (
  UPDATE public.drivers SET iqama_number = '1111111111' WHERE id = current_setting('test.d1')::uuid RETURNING 1
)
SELECT is((SELECT count(*) FROM updated), 0::bigint, 'Driver cannot directly update drivers row via RLS');

-- 3: Non-driver / admin without driver identity gets 42501 when calling accept_driver_agreement
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT throws_ok(
  $$ SELECT public.accept_driver_agreement(1) $$,
  '42501', NULL, 'Non-driver cannot call accept_driver_agreement'
);

-- 4-6: Driver 1 can accept own agreement; Driver 2 remains unaccepted; admin profile RPC returns fields
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT lives_ok(
  $$ SELECT public.accept_driver_agreement(1) $$,
  'Driver can accept own work agreement via RPC'
);

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT is(
  (public.get_driver_profile(current_setting('test.d1')::uuid, public.app_today()) -> 'driver' ->> 'iqama_number'),
  '2456789012',
  'Admin get_driver_profile includes iqama_number'
);
SELECT is(
  (public.get_driver_profile(current_setting('test.d2')::uuid, public.app_today()) -> 'driver' ->> 'agreement_accepted_at'),
  NULL::text,
  'Unaccepted driver keeps agreement_accepted_at as NULL'
);

SELECT finish();
ROLLBACK;
