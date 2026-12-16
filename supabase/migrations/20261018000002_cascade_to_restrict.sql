-- =============================================================================
-- Tier 1 Fix #4: Change ON DELETE CASCADE to ON DELETE RESTRICT on financial tables
-- =============================================================================
-- The initial schema used CASCADE on rides/expenses/daily_summary FK references
-- to drivers and vehicles. This means accidentally deleting a driver or vehicle
-- row (e.g. in Supabase Studio) permanently destroys all their historical
-- financial records with zero recovery path.
--
-- The application already uses soft-delete patterns (status = 'Left', 'Inactive').
-- This migration changes FKs to RESTRICT so the database itself prevents
-- accidental hard-deletes of entities that have financial history.
-- =============================================================================

-- ── RIDES ────────────────────────────────────────────────────────────────────

-- rides.driver_id: CASCADE → RESTRICT
ALTER TABLE public.rides
  DROP CONSTRAINT IF EXISTS rides_driver_id_fkey;
ALTER TABLE public.rides
  ADD CONSTRAINT rides_driver_id_fkey
  FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON DELETE RESTRICT;

-- rides.vehicle_id: CASCADE → RESTRICT
ALTER TABLE public.rides
  DROP CONSTRAINT IF EXISTS rides_vehicle_id_fkey;
ALTER TABLE public.rides
  ADD CONSTRAINT rides_vehicle_id_fkey
  FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE RESTRICT;

-- ── EXPENSES ─────────────────────────────────────────────────────────────────

-- expenses.driver_id: CASCADE → RESTRICT
ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_driver_id_fkey;
ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_driver_id_fkey
  FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON DELETE RESTRICT;

-- expenses.vehicle_id: CASCADE → RESTRICT
ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_vehicle_id_fkey;
ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_vehicle_id_fkey
  FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE RESTRICT;

-- ── DAILY SUMMARY ────────────────────────────────────────────────────────────

-- daily_summary.driver_id: CASCADE → RESTRICT
ALTER TABLE public.daily_summary
  DROP CONSTRAINT IF EXISTS daily_summary_driver_id_fkey;
ALTER TABLE public.daily_summary
  ADD CONSTRAINT daily_summary_driver_id_fkey
  FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON DELETE RESTRICT;

-- daily_summary.vehicle_id: CASCADE → RESTRICT
ALTER TABLE public.daily_summary
  DROP CONSTRAINT IF EXISTS daily_summary_vehicle_id_fkey;
ALTER TABLE public.daily_summary
  ADD CONSTRAINT daily_summary_vehicle_id_fkey
  FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE RESTRICT;

-- ── SALARY CALCULATIONS ─────────────────────────────────────────────────────
-- Already uses plain REFERENCES (no CASCADE), but lock it down explicitly.

ALTER TABLE public.salary_calculations
  DROP CONSTRAINT IF EXISTS salary_calculations_vehicle_id_fkey;
ALTER TABLE public.salary_calculations
  ADD CONSTRAINT salary_calculations_vehicle_id_fkey
  FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE RESTRICT;

-- ── DRIVER COMPENSATION ─────────────────────────────────────────────────────

ALTER TABLE public.driver_compensation
  DROP CONSTRAINT IF EXISTS driver_compensation_driver_id_fkey;
ALTER TABLE public.driver_compensation
  ADD CONSTRAINT driver_compensation_driver_id_fkey
  FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON DELETE RESTRICT;
