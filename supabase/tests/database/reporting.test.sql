-- Database totals and voucher reporting (admin & driver isolation).
-- Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(5);

-- ─── Fixtures ────────────────────────────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'd1@test.local');

INSERT INTO public.vehicles (id, make, model, year, plate_number) VALUES
  ('a5000000-0000-0000-0000-00000000000a', 'Car', 'Main', 2024, 'RP-A'),
  ('a5000000-0000-0000-0000-00000000000b', 'Car', 'Second', 2024, 'RP-B'),
  ('a5000000-0000-0000-0000-00000000000c', 'Car', 'Busy', 2024, 'RP-C'),
  ('a5000000-0000-0000-0000-00000000000d', 'Car', 'Vouchers', 2024, 'RP-D');
INSERT INTO public.drivers (id, name, linked_auth_id, vehicle_id) VALUES
  ('c5000000-0000-0000-0000-000000000001', 'Driver One', '00000000-0000-0000-0000-0000000000d1', 'a5000000-0000-0000-0000-00000000000a'),
  ('c5000000-0000-0000-0000-000000000002', 'Driver Two', NULL, 'a5000000-0000-0000-0000-00000000000b');

INSERT INTO public.rides (id, driver_id, vehicle_id, amount, payment_method, ride_date) VALUES
  ('d5000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-00000000000a', 100, 'Cash', public.app_today() - 20),
  ('d5000000-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-00000000000a', 200, 'Cash', public.app_today()),
  ('d5000000-0000-0000-0000-000000000003', 'c5000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-00000000000b', 1000, 'Cash', public.app_today());
INSERT INTO public.rides (driver_id, vehicle_id, amount, payment_method, payment_status, ride_date) VALUES
  ('c5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-00000000000d', 40, 'Voucher', 'Outstanding', public.app_today() - 1),
  ('c5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-00000000000d', 25, 'Voucher', 'Collected', public.app_today() - 1);

-- 1,200 daily rows on vehicle C: more than the API's 1,000-row page.
INSERT INTO public.daily_summary (summary_date, driver_id, vehicle_id, total_revenue, total_expenses, net_revenue)
SELECT '2020-01-01'::date + n, 'c5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-00000000000c', 1, 0, 1
FROM generate_series(0, 1199) n;

-- ─── Admin ───────────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","app_metadata":{"role":"admin"}}';

SELECT is((SELECT total_revenue FROM public.get_period_financials(public.app_today() - 30, public.app_today())
           WHERE vehicle_id = 'a5000000-0000-0000-0000-00000000000a'), 300.00::numeric,
  'admin totals cover the whole period');
SELECT is((SELECT total_revenue FROM public.get_period_financials('2020-01-01', '2030-12-31')
           WHERE vehicle_id = 'a5000000-0000-0000-0000-00000000000c'), 1200.00::numeric,
  'H3: totals over 1,200 rows are complete (computed in the database)');
SELECT is((SELECT total_revenue FROM public.get_daily_totals(public.app_today(), public.app_today())), 1200.00::numeric,
  'daily totals add every vehicle for the day');
SELECT is((SELECT voucher_outstanding || '/' || voucher_collected FROM public.get_period_financials(public.app_today() - 1, public.app_today() - 1)
           WHERE vehicle_id = 'a5000000-0000-0000-0000-00000000000d'), '40.00/25.00',
  'M7: outstanding and collected vouchers come from each ride''s payment status');

-- ─── Driver sees only own vehicles/totals ────────────────────────────────────
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","app_metadata":{"role":"driver"}}';
SELECT is((SELECT count(*) FROM public.get_period_financials(public.app_today() - 30, public.app_today())
           WHERE vehicle_id = 'a5000000-0000-0000-0000-00000000000b'), 0::bigint,
  'driver cannot see another vehicle''s totals');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
