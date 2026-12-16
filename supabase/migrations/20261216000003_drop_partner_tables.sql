-- =============================================================================
-- Remove Partner Portal (Part 3): Drop partner tables & triggers
-- =============================================================================

-- 1. Remove partner delete-guard branch from _guard_record_delete()
DROP TRIGGER IF EXISTS partners_protect_records ON public.partners;

CREATE OR REPLACE FUNCTION public._guard_record_delete()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_found text;
BEGIN
  IF TG_TABLE_NAME = 'drivers' THEN
    SELECT what INTO v_found FROM (
      SELECT 'rides' AS what WHERE EXISTS (SELECT 1 FROM rides WHERE driver_id = OLD.id)
      UNION ALL SELECT 'expenses' WHERE EXISTS (SELECT 1 FROM expenses WHERE driver_id = OLD.id)
      UNION ALL SELECT 'cash handovers' WHERE EXISTS (SELECT 1 FROM cash_handovers WHERE driver_id = OLD.id)
      UNION ALL SELECT 'monthly settlements' WHERE EXISTS (SELECT 1 FROM driver_settlements WHERE driver_id = OLD.id)
      UNION ALL SELECT 'pay records' WHERE EXISTS (SELECT 1 FROM driver_pay_calculations WHERE driver_id = OLD.id)
    ) x LIMIT 1;
    IF v_found IS NOT NULL THEN
      RAISE EXCEPTION 'This driver has % and cannot be deleted. Mark the driver as Left instead; every record is kept.', v_found
        USING ERRCODE = '23503';
    END IF;

  ELSIF TG_TABLE_NAME = 'vehicles' THEN
    SELECT what INTO v_found FROM (
      SELECT 'rides' AS what WHERE EXISTS (SELECT 1 FROM rides WHERE vehicle_id = OLD.id)
      UNION ALL SELECT 'expenses' WHERE EXISTS (SELECT 1 FROM expenses WHERE vehicle_id = OLD.id OR charged_vehicle_id = OLD.id)
      UNION ALL SELECT 'payouts' WHERE EXISTS (SELECT 1 FROM salary_calculations WHERE vehicle_id = OLD.id)
      UNION ALL SELECT 'adjustments' WHERE EXISTS (SELECT 1 FROM salary_adjustments WHERE vehicle_id = OLD.id)
    ) x LIMIT 1;
    IF v_found IS NOT NULL THEN
      RAISE EXCEPTION 'This vehicle has % and cannot be deleted. Set it to Inactive instead; every record is kept.', v_found
        USING ERRCODE = '23503';
    END IF;
  END IF;

  RETURN OLD;
END;
$$;

-- 2. Drop partner tables (historical audit_log entries remain intact)
DROP TABLE IF EXISTS public.partner_voucher_shares CASCADE;
DROP TABLE IF EXISTS public.settlements CASCADE;
DROP TABLE IF EXISTS public.salary_calculation_shares CASCADE;
DROP TABLE IF EXISTS public.vehicle_partners CASCADE;
DROP TABLE IF EXISTS public.partners CASCADE;
