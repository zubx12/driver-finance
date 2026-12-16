-- =============================================================================
-- Tests for get_driver_live_balance (migration 20261218000002)
-- =============================================================================

BEGIN;
SELECT plan(6);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_driver1_auth uuid := gen_random_uuid();
  v_driver2_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_d1 uuid;
  v_d2 uuid;
  v_today date := public.app_today();
  v_two_months_ago date := (date_trunc('month', v_today) - interval '2 months')::date;
  v_one_month_ago date := (date_trunc('month', v_today) - interval '1 month')::date;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'live-admin@example.com'),
    (v_driver1_auth, 'live-d1@example.com'),
    (v_driver2_auth, 'live-d2@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Hiace', 2024, 'LIVE 100') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id) VALUES
    ('Live Driver One', 'live_d1', v_driver1_auth, 'Active', v_veh),
    ('Live Driver Two', 'live_d2', v_driver2_auth, 'Active', NULL);

  SELECT id INTO v_d1 FROM public.drivers WHERE linked_auth_id = v_driver1_auth;
  SELECT id INTO v_d2 FROM public.drivers WHERE linked_auth_id = v_driver2_auth;

  -- Closed settlement 2 months ago carrying forward 300 owed by driver
  INSERT INTO public.driver_settlements (
    driver_id, period_start, opening_balance, cash_collected, vouchers_collected,
    expenses_paid, driver_pay, handovers_confirmed, closing_balance, settled_amount,
    settle_method, carried_forward, details, closed_by
  ) VALUES (
    v_d1, v_two_months_ago, 0, 500, 0, 0, 0, 0, 500, 200, 'cash', 300, '{}'::jsonb, v_admin
  );

  -- Unclosed cash rides spanning last month AND current month (neither closed yet)
  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date) VALUES
    (v_d1, v_veh, 600, 'Cash', 'Received', v_one_month_ago + 4),
    (v_d1, v_veh, 400, 'Cash', 'Received', v_today),
    (v_d1, v_veh, 999, 'Voucher', 'Outstanding', v_today);

  -- Driver-paid expense in unclosed period + confirmed handover + submitted handover
  INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, paid_by, receipt_image_url, expense_date) VALUES
    (v_d1, v_veh, 150, 'Fuel', 'Cash', 'driver', v_d1::text || '/' || to_char(v_one_month_ago + 6, 'YYYY-MM-DD') || '/r.jpg', v_one_month_ago + 6);

  INSERT INTO public.cash_handovers (driver_id, amount, handover_date, method, status, reviewed_by, reviewed_at) VALUES
    (v_d1, 250, v_today, 'cash', 'confirmed', v_admin, now()),
    (v_d1, 100, v_today, 'cash', 'submitted', NULL, NULL);

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.d1_auth', v_driver1_auth::text, true);
  PERFORM set_config('test.d2_auth', v_driver2_auth::text, true);
  PERFORM set_config('test.d1', v_d1::text, true);
  PERFORM set_config('test.d2', v_d2::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1: Driver 1 can view own live balance
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d1_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'running_balance')::numeric,
  900.00::numeric,
  'Live balance sums carried_forward (300) + unclosed cash (600+400) - driver expense (150) - confirmed handover (250) = 900'
);

-- 2: Driver 2 cannot view Driver 1 balance
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.d2_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ SELECT public.get_driver_live_balance(current_setting('test.d1')::uuid) $$,
  '42501', NULL, 'Driver cannot view another driver live balance'
);

-- 3-6: Admin sees exact breakdown including submitted handover info & excludes closed period
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'opening_balance')::numeric,
  300.00::numeric,
  'Admin sees carried_forward opening balance from latest closed month'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'cash_collected')::numeric,
  1000.00::numeric,
  'Admin sees cumulative cash collected across all unclosed months'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d1')::uuid)->>'handovers_submitted')::numeric,
  100.00::numeric,
  'Admin sees unconfirmed submitted handovers separately'
);
SELECT is(
  (public.get_driver_live_balance(current_setting('test.d2')::uuid)->>'running_balance')::numeric,
  0.00::numeric,
  'Driver with no settlements or entries returns 0 running balance'
);

SELECT finish();
ROLLBACK;
