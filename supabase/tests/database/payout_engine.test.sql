-- Payout engine tests (driver pay, loss carry-forward, company net, rounding, setup).
-- Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(30);

-- ─── Fixtures (as the migration owner) ───────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'driver1@test.local');

INSERT INTO public.vehicles (id, make, model, year, plate_number) VALUES
  ('11111111-0000-0000-0000-00000000000b', 'Car', 'B', 2024, 'EX-B'),
  ('11111111-0000-0000-0000-00000000000d', 'Car', 'D', 2024, 'EX-D'),
  ('11111111-0000-0000-0000-00000000000f', 'Car', 'F', 2024, 'EX-F'),
  ('11111111-0000-0000-0000-000000000010', 'Car', 'G', 2024, 'EX-G'),
  ('11111111-0000-0000-0000-000000000011', 'Car', 'H', 2024, 'EX-H'),
  ('11111111-0000-0000-0000-000000000012', 'Car', 'I', 2024, 'EX-I');

INSERT INTO public.drivers (id, name, linked_auth_id, vehicle_id) VALUES
  ('33333333-0000-0000-0000-000000000001', 'Driver 1', '00000000-0000-0000-0000-0000000000d1', '11111111-0000-0000-0000-00000000000b'),
  ('33333333-0000-0000-0000-000000000002', 'Driver 2', NULL, '11111111-0000-0000-0000-00000000000d'),
  ('33333333-0000-0000-0000-000000000003', 'Driver 3', NULL, '11111111-0000-0000-0000-000000000010'),
  ('33333333-0000-0000-0000-000000000004', 'Driver 4', NULL, '11111111-0000-0000-0000-000000000011');

INSERT INTO public.driver_compensation
  (driver_id, vehicle_id, compensation_type, commission_percentage, fixed_salary_amount, bonus_rate, pay_frequency, effective_from, effective_to) VALUES
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 'commission', 35, NULL, 0, 'monthly', '2026-01-01', NULL),
  ('33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-00000000000d', 'fixed_salary', NULL, 4000, 8, 'monthly', '2026-01-01', NULL),
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000f', 'commission', 30, NULL, 0, 'monthly', '2026-01-01', NULL),
  ('33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-00000000000f', 'commission', 30, NULL, 0, 'monthly', '2026-01-01', NULL),
  ('33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000010', 'commission', 20, NULL, 0, 'monthly', '2026-01-01', '2026-06-16'),
  ('33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000010', 'commission', 30, NULL, 0, 'monthly', '2026-06-16', NULL),
  ('33333333-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000011', 'fixed_salary', NULL, 3000, 0, 'monthly', '2026-06-16', NULL);

INSERT INTO public.daily_summary (summary_date, driver_id, vehicle_id, total_revenue, total_expenses, net_revenue) VALUES
  ('2026-06-10', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 10000, 2000, 8000),
  ('2026-06-10', '33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-00000000000d', 3000, 0, 3000),
  ('2026-06-10', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000f', 5000, 0, 5000),
  ('2026-06-10', '33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-00000000000f', 3000, 0, 3000),
  ('2026-06-10', '33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000010', 1000, 0, 1000),
  ('2026-06-20', '33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000010', 2000, 0, 2000),
  ('2026-06-20', '33333333-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000011', 10000, 0, 10000),
  ('2026-06-10', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000012', 0, 500, -500),
  ('2026-07-10', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000012', 2000, 0, 2000);

CREATE TEMP TABLE r AS
SELECT v.id AS vehicle_id, public._salary_compute(v.id, '2026-06-01') AS result
FROM public.vehicles v
WHERE v.plate_number LIKE 'EX-%' AND v.plate_number <> 'EX-I';
GRANT SELECT ON r TO authenticated;

CREATE FUNCTION pg_temp.val(p_vehicle text, p_key text) RETURNS numeric LANGUAGE sql AS $$
  SELECT (result ->> p_key)::numeric FROM r
  WHERE vehicle_id = ('11111111-0000-0000-0000-0000000000' || p_vehicle)::uuid $$;
CREATE FUNCTION pg_temp.pay(p_vehicle text, p_driver text) RETURNS numeric LANGUAGE sql AS $$
  SELECT sum((d ->> 'driver_pay_amount')::numeric)
  FROM r, jsonb_array_elements(r.result -> 'driver_pay') d
  WHERE r.vehicle_id = ('11111111-0000-0000-0000-0000000000' || p_vehicle)::uuid
    AND d ->> 'driver_id' = '33333333-0000-0000-0000-00000000000' || p_driver $$;

-- ─── Worked examples ─────────────────────────────────────────────────────────
SELECT is(pg_temp.pay('0b', '1'), 2800.00, 'B: 35% commission driver gets 2,800');
SELECT is(pg_temp.val('0b', 'company_net'), 5200.00, 'B: company net is 5,200');

SELECT is(pg_temp.pay('0d', '2'), 4240.00, 'D: salary 4,000 + 8% bonus on 3,000 = 4,240');
SELECT is(pg_temp.val('0d', 'company_net'), 0.00, 'D: loss month, company net is 0');
SELECT is(pg_temp.val('0d', 'loss_carried_forward'), 1240.00, 'D: loss of 1,240 carried forward');

SELECT is(pg_temp.pay('0f', '1'), 1500.00, 'F: commission on own net (30% of 5,000)');
SELECT is(pg_temp.pay('0f', '2'), 900.00, 'F: commission on own net (30% of 3,000)');
SELECT is(pg_temp.val('0f', 'company_net'), 5600.00, 'F: company keeps the rest');

-- ─── Regressions ─────────────────────────────────────────────────────────────
SELECT is(pg_temp.pay('10', '3'), 800.00, 'C4: pay terms changed mid-month still pay both parts (200 + 600)');
SELECT is(pg_temp.pay('11', '4'), 1500.00, 'D1: salary starting mid-month is pro-rated (15 of 30 days)');
SELECT is(pg_temp.val('11', 'company_net'), 8500.00, 'D1: company keeps net minus pro-rated salary');

SELECT ok(
  (SELECT bool_and(
     (result ->> 'net_revenue')::numeric
     = (result ->> 'driver_pay_total')::numeric
       + (result ->> 'company_net')::numeric
       + (result ->> 'loss_brought_forward')::numeric
       - (result ->> 'loss_carried_forward')::numeric)
   FROM r),
  'Every calculation balances to the cent');

-- ─── Carry-forward, finalize, immutability (as admin) ────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","app_metadata":{"role":"admin"}}';

SELECT lives_ok($$ SELECT public.calculate_salary('11111111-0000-0000-0000-000000000012', '2026-06-01') $$,
  'admin can calculate a draft');
SELECT is((SELECT loss_carried_forward FROM public.salary_calculations
           WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-06-01'), 500.00,
  'June loss of 500 recorded');
SELECT lives_ok($$ SELECT public.finalize_salary((SELECT id FROM public.salary_calculations
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-06-01')) $$,
  'admin can finalize');
SELECT throws_ok($$ SELECT public.finalize_salary((SELECT id FROM public.salary_calculations
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-06-01')) $$,
  '42501', NULL, 'C5: finalizing twice is refused');
SELECT throws_ok($$ UPDATE public.salary_calculations SET net_revenue = 0
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-06-01' $$,
  '42501', NULL, 'C5: a finalized calculation cannot be edited');
SELECT throws_ok($$ INSERT INTO public.driver_pay_calculations (calculation_id, driver_id, compensation_type, driver_pay_amount)
  VALUES ((SELECT id FROM public.salary_calculations
    WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-06-01'),
    '33333333-0000-0000-0000-000000000001', 'commission', 1) $$,
  '42501', NULL, 'C5: lines of a finalized calculation cannot be edited');

SELECT lives_ok($$ SELECT public.calculate_salary('11111111-0000-0000-0000-000000000012', '2026-07-01') $$,
  'July draft calculated');
SELECT is((SELECT loss_brought_forward FROM public.salary_calculations
           WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-07-01'), 500.00,
  'D2: June loss brought into July');

SELECT lives_ok($$ SELECT public.set_company_expenses((SELECT id FROM public.salary_calculations
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-07-01'), 200, 'insurance') $$,
  'company expenses saved');
SELECT is((SELECT net_revenue FROM public.salary_calculations
           WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-07-01'), 1800.00,
  'C3: company expenses recalculate the whole draft');

RESET ROLE;
INSERT INTO public.daily_summary (summary_date, driver_id, vehicle_id, total_revenue, total_expenses, net_revenue)
VALUES ('2026-07-11', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000012', 100, 0, 100);
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","app_metadata":{"role":"admin"}}';
SELECT throws_ok($$ SELECT public.finalize_salary((SELECT id FROM public.salary_calculations
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000012' AND period_start = '2026-07-01')) $$,
  '40001', NULL, 'Finalizing a stale draft is refused');

-- ─── Vehicle setup rules ─────────────────────────────────────────────────────
SELECT throws_ok($$ SELECT public.set_vehicle_driver_pay('11111111-0000-0000-0000-00000000000b',
  '{"compensation_type":"commission","commission_percentage":0,"bonus_rate":0}') $$,
  '22023', NULL, 'zero commission percentage is rejected');
SELECT lives_ok($$ SELECT public.set_vehicle_driver_pay('11111111-0000-0000-0000-00000000000b',
  '{"compensation_type":"commission","commission_percentage":35,"bonus_rate":0}') $$,
  'Re-saving unchanged driver pay succeeds');
SELECT is((SELECT count(*) FROM public.driver_compensation
           WHERE driver_id = '33333333-0000-0000-0000-000000000001' AND vehicle_id = '11111111-0000-0000-0000-00000000000b'), 1::bigint,
  'C4: re-saving unchanged pay does not re-date it');
SELECT lives_ok($$ SELECT public.assign_driver('11111111-0000-0000-0000-00000000000b', NULL) $$,
  'Unassigning driver succeeds');
SELECT ok((SELECT effective_to IS NOT NULL FROM public.driver_compensation
           WHERE driver_id = '33333333-0000-0000-0000-000000000001' AND vehicle_id = '11111111-0000-0000-0000-00000000000b'),
  'C4: unassigning a driver closes their pay on the old vehicle');

RESET ROLE;

-- ─── Rollup and expense allocation ───────────────────────────────────────────
INSERT INTO public.rides (id, driver_id, vehicle_id, amount, payment_method, ride_date)
VALUES ('44444444-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 100, 'Cash', '2026-08-01');
UPDATE public.rides SET ride_date = '2026-08-02' WHERE id = '44444444-0000-0000-0000-000000000001';
SELECT is((SELECT total_revenue FROM public.daily_summary WHERE summary_date = '2026-08-01'
           AND vehicle_id = '11111111-0000-0000-0000-00000000000b'), 0.00,
  'M1: moving a ride to another day empties the day it left');

INSERT INTO public.expenses (driver_id, vehicle_id, allocation, amount, category, payment_method, receipt_image_url, expense_date)
VALUES ('33333333-0000-0000-0000-000000000001', NULL, 'Company', 75, 'Office', 'Cash', '33333333-0000-0000-0000-000000000001/2026-08-03/r.jpg', '2026-08-03');
SELECT is((SELECT count(*) FROM public.daily_summary WHERE summary_date = '2026-08-03'), 0::bigint,
  'D5: company expenses do not reduce any vehicle net');
SELECT throws_ok($$ INSERT INTO public.expenses (driver_id, vehicle_id, allocation, amount, category, payment_method, receipt_image_url, expense_date)
  VALUES ('33333333-0000-0000-0000-000000000001', NULL, 'Vehicle', 10, 'Fuel', 'Cash', '33333333-0000-0000-0000-000000000001/2026-08-03/z.jpg', '2026-08-03') $$,
  '23514', NULL, 'D5: a vehicle expense must name the vehicle');

-- ─── Non-admins cannot run the engine ────────────────────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","app_metadata":{"role":"driver"},"user_metadata":{"role":"admin"}}';
SELECT throws_ok($$ SELECT public.run_salary_month('2026-06-01') $$, '42501', NULL,
  'A driver cannot run payouts');
RESET ROLE;

-- ─── Example G (revenue 9,000 - driver expenses 2,000 - office 1,000 = 6,000) ─
INSERT INTO public.vehicles (id, make, model, year, plate_number)
VALUES ('11111111-0000-0000-0000-000000000013', 'Car', 'Owner example', 2024, 'OWNER-G');
INSERT INTO public.daily_summary (summary_date, driver_id, vehicle_id, total_revenue, total_expenses, net_revenue)
VALUES ('2026-06-15', '33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000013', 9000, 2000, 7000);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","app_metadata":{"role":"admin"}}';
SELECT public.calculate_salary('11111111-0000-0000-0000-000000000013', '2026-06-01');
SELECT public.set_company_expenses((SELECT id FROM public.salary_calculations
  WHERE vehicle_id = '11111111-0000-0000-0000-000000000013' AND period_start = '2026-06-01'), 1000, 'office expenses');
RESET ROLE;

SELECT is((SELECT net_revenue FROM public.salary_calculations
           WHERE vehicle_id = '11111111-0000-0000-0000-000000000013' AND period_start = '2026-06-01'), 6000.00::numeric,
  'G: 9,000 revenue - 2,000 driver expenses - 1,000 office expenses = 6,000');

SELECT * FROM finish();
ROLLBACK;
