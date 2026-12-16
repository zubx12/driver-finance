-- =============================================================================
-- Tests for migration 20261220000001: live pay deduction + direct handover
-- + one-click driver month settlement.
-- =============================================================================

BEGIN;
SELECT plan(8);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_driver1_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_d1 uuid;
  v_today date := public.app_today();
  v_prev_month date := (date_trunc('month', v_today) - interval '1 month')::date;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'quick-admin@example.com'),
    (v_driver1_auth, 'quick-d1@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Hiace', 2024, 'QCK 100') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Quick Driver', 'quick_d1', v_driver1_auth, 'Active', v_veh)
  RETURNING id INTO v_d1;

  -- 40% commission from start of previous month
  INSERT INTO public.driver_compensation (driver_id, vehicle_id, compensation_type, pay_frequency, commission_percentage, effective_from)
  VALUES (v_d1, v_veh, 'commission', 'monthly', 40, v_prev_month);

  -- 1000 cash ride in previous month -> live earned pay should be 400 -> live balance = 600
  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date)
  VALUES (v_d1, v_veh, 1000, 'Cash', 'Received', v_prev_month + 5);

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.d1_auth', v_driver1_auth::text, true);
  PERFORM set_config('test.d1', v_d1::text, true);
  PERFORM set_config('test.prev_month', v_prev_month::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1: Live balance deducts unfinalized 40% commission (1000 - 400 = 600)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'estimated_pay')::numeric,
  400.00::numeric,
  'Live balance computes unfinalized estimated pay from driver compensation and daily summary'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'running_balance')::numeric,
  600.00::numeric,
  'Live running balance reflects cash minus live earned commission without running Month End'
);

-- 2: Non-admin cannot call admin_record_handover or admin_quick_settle_driver_month
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ SELECT public.admin_record_handover(current_setting('test.d1')::uuid, 100, public.app_today(), 'cash') $$,
  '42501', NULL, 'Driver cannot call admin_record_handover'
);
SELECT throws_ok(
  $$ SELECT public.admin_quick_settle_driver_month(current_setting('test.d1')::uuid, current_setting('test.prev_month')::date, 400, 'cash') $$,
  '42501', NULL, 'Driver cannot call admin_quick_settle_driver_month'
);

-- 3: Admin records confirmed handover directly -> reduces live balance from 600 to 400
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT lives_ok(
  $$ SELECT public.admin_record_handover(current_setting('test.d1')::uuid, 200, (date_trunc('month', public.app_today()) - interval '1 month' + interval '10 days')::date, 'cash', 'H-01') $$,
  'Admin can record a confirmed handover directly'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'running_balance')::numeric,
  400.00::numeric,
  'Confirmed direct handover reduces live balance immediately'
);

-- 4: One-click quick settle finalizes payout + closes month + clears balance to 0
SELECT lives_ok(
  $$ SELECT public.admin_quick_settle_driver_month(current_setting('test.d1')::uuid, current_setting('test.prev_month')::date, 400, 'cash', 'S-01', 'Monthly settle') $$,
  'Admin can quick-settle an open past month directly without visiting Month End'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'running_balance')::numeric,
  0.00::numeric,
  'Live balance becomes 0 after one-click settlement'
);

SELECT finish();
ROLLBACK;
