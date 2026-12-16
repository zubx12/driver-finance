-- =============================================================================
-- Tests for admin_add_expense RPC (migration 20261219000001)
-- =============================================================================

BEGIN;
SELECT plan(9);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_drv_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_drv uuid;
  v_today date := public.app_today();
  v_closed_start date := (date_trunc('month', v_today) - interval '2 months')::date;
  v_closed_end date := (date_trunc('month', v_today) - interval '1 month' - interval '1 day')::date;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'adm-exp-admin@example.com'),
    (v_drv_auth, 'adm-exp-drv@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Hyundai', 'Staria', 2024, 'EXP 404') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Expense Test Driver', 'exp_drv', v_drv_auth, 'Active', v_veh) RETURNING id INTO v_drv;

  -- Finalized historical payout month to test finalized-month protection
  INSERT INTO public.salary_calculations (
    vehicle_id, period_start, period_end, status, total_revenue, total_expenses,
    company_expenses, charged_expenses, adjustments_total, net_revenue, finalized_at, finalized_by
  ) VALUES (
    v_veh, v_closed_start, v_closed_end, 'finalized', 1000, 0, 0, 0, 0, 1000, now(), v_admin
  );

  -- Baseline cash ride today = 1000
  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date)
  VALUES (v_drv, v_veh, 1000, 'Cash', 'Received', v_today);

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.drv_auth', v_drv_auth::text, true);
  PERFORM set_config('test.drv', v_drv::text, true);
  PERFORM set_config('test.veh', v_veh::text, true);
  PERFORM set_config('test.closed_day', (v_closed_start + 5)::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1: Driver cannot call admin_add_expense
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ SELECT public.admin_add_expense(
       current_setting('test.drv')::uuid, current_setting('test.veh')::uuid,
       public.app_today(), 100, 'Fuel', 'Cash', 'driver', 'Vehicle', 'Test',
       current_setting('test.drv') || '/' || to_char(public.app_today(), 'YYYY-MM-DD') || '/r1.jpg'
     ) $$,
  '42501', NULL, 'Driver cannot call admin_add_expense'
);

-- Switch to admin
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);

-- 2: Admin adds expense paid by driver (200) -> live balance becomes 1000 - 200 = 800
SELECT ok(
  (public.admin_add_expense(
    current_setting('test.drv')::uuid, current_setting('test.veh')::uuid,
    public.app_today(), 200, 'Fuel', 'Cash', 'driver', 'Vehicle', 'Added by admin for driver',
    current_setting('test.drv') || '/' || to_char(public.app_today(), 'YYYY-MM-DD') || '/r1.jpg'
  )->>'id') IS NOT NULL,
  'Admin can add driver-paid vehicle expense'
);

SELECT is(
  (public.get_driver_live_balance(current_setting('test.drv')::uuid)->>'running_balance')::numeric,
  800.00::numeric,
  'Driver-paid expense added by admin reduces running balance owed (1000 - 200 = 800)'
);

-- 3: Admin adds expense paid by office (300 Terkhees) -> vehicle expenses = 500, driver owed remains 800
SELECT ok(
  (public.admin_add_expense(
    current_setting('test.drv')::uuid, current_setting('test.veh')::uuid,
    public.app_today(), 300, 'Terkhees', 'Transfer', 'office', 'Vehicle', 'Annual registration',
    current_setting('test.drv') || '/' || to_char(public.app_today(), 'YYYY-MM-DD') || '/r2.jpg'
  )->>'paid_by') = 'office',
  'Admin can add office-paid vehicle expense'
);

SELECT is(
  ((public.get_vehicle_range_records(current_setting('test.veh')::uuid, public.app_today(), public.app_today())->'summary'->>'expenses_total')::numeric = 500.00)
  AND ((public.get_driver_live_balance(current_setting('test.drv')::uuid)->>'running_balance')::numeric = 800.00),
  true,
  'Office-paid vehicle expense counts in vehicle expenses (500) without reducing driver cash owed (800)'
);

-- 4: Finalized payout month still rejects admin expense insertion
SELECT throws_ok(
  $$ SELECT public.admin_add_expense(
       current_setting('test.drv')::uuid, current_setting('test.veh')::uuid,
       current_setting('test.closed_day')::date, 50, 'Fuel', 'Cash', 'driver', 'Vehicle', 'Too late',
       current_setting('test.drv') || '/' || current_setting('test.closed_day') || '/r3.jpg'
     ) $$,
  '23514', NULL, 'Admin cannot insert expense into finalized vehicle payout month'
);

-- 5: Admin can add expense WITHOUT uploading a receipt (defaults cleanly to /admin-entry)
SELECT set_config(
  'test.no_rcpt_id',
  (public.admin_add_expense(
    current_setting('test.drv')::uuid, NULL,
    public.app_today(), 1100, 'Shahria', 'Cash', 'driver', 'Driver', 'Monthly desk entry',
    NULL
  )->>'id'),
  true
);

SELECT is(
  (SELECT receipt_image_url FROM public.expenses WHERE id = current_setting('test.no_rcpt_id')::uuid),
  current_setting('test.drv') || '/' || to_char(public.app_today(), 'YYYY-MM-DD') || '/admin-entry',
  'Admin can save expense without receipt file'
);

-- 6: Admin-entry expense without file does NOT trigger MISSING_RECEIPT alert
SELECT is(
  (SELECT count(*)::integer FROM public.get_admin_compliance_alerts() WHERE id = 'missing-receipt:' || current_setting('test.no_rcpt_id')),
  0,
  'Admin-entry expense without receipt does not raise MISSING_RECEIPT alert'
);

-- 7: Driver still cannot bypass receipt upload using admin-entry path
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);
SELECT throws_ok(
  $$ INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, payment_method, paid_by, allocation, receipt_image_url, expense_date)
     VALUES (
       current_setting('test.drv')::uuid, current_setting('test.veh')::uuid,
       50, 'Fuel', 'Cash', 'driver', 'Vehicle',
       current_setting('test.drv') || '/' || to_char(public.app_today(), 'YYYY-MM-DD') || '/admin-entry',
       public.app_today()
     ) $$,
  '23514', NULL, 'Driver cannot fake admin-entry receipt path'
);

SELECT finish();
ROLLBACK;
