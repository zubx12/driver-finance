-- =============================================================================
-- Tests for admin_edit_ride and admin_edit_expense RPCs (20261221000009)
-- =============================================================================

BEGIN;
SELECT plan(10);

DO $$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_drv_auth uuid := gen_random_uuid();
  v_other_drv_auth uuid := gen_random_uuid();
  v_veh uuid;
  v_drv uuid;
  v_ride_id uuid;
  v_exp_id uuid;
  v_today date := public.app_today();
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_admin, 'edit-test-admin@example.com'),
    (v_drv_auth, 'edit-test-drv@example.com'),
    (v_other_drv_auth, 'edit-test-drv2@example.com');

  INSERT INTO public.vehicles (make, model, year, plate_number)
  VALUES ('Toyota', 'Camry', 2024, 'EDT 101') RETURNING id INTO v_veh;

  INSERT INTO public.drivers (name, username, linked_auth_id, status, vehicle_id)
  VALUES ('Edit Test Driver', 'edit_drv_1', v_drv_auth, 'Active', v_veh) RETURNING id INTO v_drv;

  INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date)
  VALUES (v_drv, v_veh, 500, 'Cash', 'Received', v_today)
  RETURNING id INTO v_ride_id;

  INSERT INTO public.expenses (driver_id, vehicle_id, amount, category, paid_by, payment_method, expense_date, receipt_image_url)
  VALUES (v_drv, v_veh, 120, 'Fuel', 'driver', 'Cash', v_today, v_drv || '/' || to_char(v_today, 'YYYY-MM-DD') || '/r1.jpg')
  RETURNING id INTO v_exp_id;

  PERFORM set_config('test.admin', v_admin::text, true);
  PERFORM set_config('test.drv_auth', v_drv_auth::text, true);
  PERFORM set_config('test.other_drv_auth', v_other_drv_auth::text, true);
  PERFORM set_config('test.drv', v_drv::text, true);
  PERFORM set_config('test.veh', v_veh::text, true);
  PERFORM set_config('test.ride_id', v_ride_id::text, true);
  PERFORM set_config('test.exp_id', v_exp_id::text, true);
END $$;

SET LOCAL ROLE authenticated;

-- 1 & 2: Driver (non-admin) is rejected with 42501 on both RPCs
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.drv_auth'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'driver'))::text, true);

SELECT throws_ok(
  $$ SELECT public.admin_edit_ride(
       current_setting('test.ride_id')::uuid, 400, public.app_today(), 'Cash',
       NULL, NULL, 'Makkah to Jeddah', 'Corrected fare', 'Driver entered wrong amount'
     ) $$,
  '42501', NULL, 'Driver cannot call admin_edit_ride'
);

SELECT throws_ok(
  $$ SELECT public.admin_edit_expense(
       current_setting('test.exp_id')::uuid, 80, public.app_today(), 'Fuel',
       'Corrected fuel', 'driver', 'Cash', 'Receipt showed 80'
     ) $$,
  '42501', NULL, 'Driver cannot call admin_edit_expense'
);

-- Switch to admin
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin'), 'role', 'authenticated', 'app_metadata', json_build_object('role', 'admin'))::text, true);

-- 3: Blank reason is rejected with 22023
SELECT throws_ok(
  $$ SELECT public.admin_edit_ride(
       current_setting('test.ride_id')::uuid, 400, public.app_today(), 'Cash',
       NULL, NULL, NULL, NULL, '   '
     ) $$,
  '22023', NULL, 'Blank edit reason is rejected'
);

-- 4 & 5: Admin corrects ride 500 -> 400 and then 400 -> 350; first original_amount stays 500
SELECT is(
  (SELECT (public.admin_edit_ride(
     current_setting('test.ride_id')::uuid, 400, public.app_today(), 'Cash',
     NULL, NULL, 'Madinah to Makkah', 'Corrected fare', 'Driver entered 500 instead of 400'
   )->>'new_amount')::numeric),
  400.00::numeric,
  'First ride edit updates amount to 400.00'
);

SELECT is(
  (SELECT coalesce(
     (SELECT original_amount FROM public.rides WHERE id = current_setting('test.ride_id')::uuid),
     NULL
   ) FROM (SELECT public.admin_edit_ride(
     current_setting('test.ride_id')::uuid, 350, public.app_today(), 'Cash',
     NULL, NULL, 'Madinah to Makkah', 'Updated again', 'Second fare review'
   )) AS _edit),
  500.00::numeric,
  'Second ride edit preserves initial original_amount = 500.00'
);

-- 6: Admin corrects expense 120 -> 80
SELECT is(
  (public.admin_edit_expense(
    current_setting('test.exp_id')::uuid, 80, public.app_today(), 'Fuel',
    'Receipt confirmed 80', 'driver', 'Cash', 'Receipt showed 80 SAR'
  )->>'new_amount')::numeric,
  80.00::numeric,
  'Admin edit updates expense amount to 80.00'
);

-- 7 & 8: Live driver balance reflects updated ride (350) - updated expense (80) = 270
SELECT is(
  (public.get_driver_live_balance(current_setting('test.drv')::uuid)->>'running_balance')::numeric,
  270.00::numeric,
  'Live balance reflects corrected ride (350) minus corrected expense (80)'
);

SELECT is(
  (SELECT total_revenue FROM public.daily_summary WHERE vehicle_id = current_setting('test.veh')::uuid AND summary_date = public.app_today()),
  350.00::numeric,
  'daily_summary total_revenue updated to 350.00'
);

-- 9 & 10: audit_log recorded both table updates and report RPC returns edit audit metadata
SELECT ok(
  (SELECT count(*) FROM public.audit_log WHERE table_name = 'rides' AND record_id = current_setting('test.ride_id')::uuid AND action = 'UPDATE') >= 2,
  'audit_log trigger recorded admin ride UPDATEs'
);

SELECT is(
  (SELECT (r->>'original_amount')::numeric
   FROM jsonb_array_elements(public.get_driver_range_records(current_setting('test.drv')::uuid, public.app_today(), public.app_today())->'rides') AS r
   WHERE r->>'id' = current_setting('test.ride_id')),
  500.00::numeric,
  'get_driver_range_records surfaces original_amount for Edited by Admin badge'
);

ROLLBACK;
