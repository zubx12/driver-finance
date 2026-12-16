-- =============================================================================
-- Vehicle Driver History with Driver Status, Dues & Clearance
-- =============================================================================
-- Shows every current and previous driver on a vehicle (including drivers who
-- are Leaving or Left) together with their live running balance and clearance
-- status so admin can immediately spot unsettled previous drivers.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_vehicle_driver_history(p_vehicle_id uuid)
RETURNS TABLE (
  driver_id uuid,
  driver_name text,
  driver_code text,
  driver_status text,
  assigned_from date,
  assigned_to date,
  running_balance numeric(12,2),
  clearance_approved boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH spans AS (
    SELECT
      a.driver_id,
      a.assigned_from,
      a.assigned_to
    FROM public.driver_vehicle_assignments a
    WHERE a.vehicle_id = p_vehicle_id

    UNION ALL

    -- Fallback: include any driver with recorded rides on this vehicle even if
    -- they have no driver_vehicle_assignments row (e.g. historical/same-day entry).
    SELECT
      r.driver_id,
      min(r.ride_date) AS assigned_from,
      (max(r.ride_date) + 1)::date AS assigned_to
    FROM public.rides r
    WHERE r.vehicle_id = p_vehicle_id
      AND NOT EXISTS (
        SELECT 1 FROM public.driver_vehicle_assignments a
        WHERE a.vehicle_id = p_vehicle_id AND a.driver_id = r.driver_id
      )
    GROUP BY r.driver_id
  )
  SELECT
    d.id AS driver_id,
    d.name AS driver_name,
    d.driver_code,
    d.status AS driver_status,
    s.assigned_from,
    s.assigned_to,
    coalesce((public.get_driver_live_balance(d.id) ->> 'running_balance')::numeric, 0)::numeric(12,2) AS running_balance,
    (
      d.status = 'Left'
      OR EXISTS (SELECT 1 FROM public.driver_clearances dc WHERE dc.driver_id = d.id)
    ) AS clearance_approved
  FROM spans s
  JOIN public.drivers d ON d.id = s.driver_id
  ORDER BY (s.assigned_to IS NULL) DESC, s.assigned_from DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_vehicle_driver_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vehicle_driver_history(uuid) TO authenticated;
