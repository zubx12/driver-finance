-- =============================================================================
-- Fleet Search Performance Indexes (100+ Vehicles & Drivers)
-- =============================================================================
-- Enables fast case-insensitive substring ILIKE search on vehicle plate numbers,
-- makes, models and driver names, usernames, and driver codes.
-- Wrapped cleanly so local PGlite test runs without pg_trgm still succeed.
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_vehicles_make_plate
  ON public.vehicles (make, plate_number);

CREATE INDEX IF NOT EXISTS idx_drivers_vehicle_id
  ON public.drivers (vehicle_id)
  WHERE vehicle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_drivers_status_name
  ON public.drivers (status, name);

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;

  CREATE INDEX IF NOT EXISTS idx_vehicles_plate_trgm
    ON public.vehicles USING gin (plate_number gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS idx_vehicles_make_trgm
    ON public.vehicles USING gin (make gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS idx_vehicles_model_trgm
    ON public.vehicles USING gin (model gin_trgm_ops);

  CREATE INDEX IF NOT EXISTS idx_drivers_name_trgm
    ON public.drivers USING gin (name gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS idx_drivers_username_trgm
    ON public.drivers USING gin (username gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS idx_drivers_code_trgm
    ON public.drivers USING gin (driver_code gin_trgm_ops);
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm trigram indexes skipped in this environment: %', SQLERRM;
END
$$;
