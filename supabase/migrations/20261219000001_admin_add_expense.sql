-- =============================================================================
-- Admin Expense Entry RPC + Receipt Storage Upload Policy
-- =============================================================================
-- Allows admins to add expenses on behalf of a driver or vehicle (either
-- paid_by = 'driver' reducing cash owed by the driver, or paid_by = 'office' /
-- 'company' for office-paid vehicle/company costs like Terkhees, Mukhalfa,
-- repairs, or Shahria), while preserving receipt_image_url NOT NULL, finalized
-- month locks, settlement locks, daily_summary refresh, and audit_log triggers.
-- =============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
WHERE id = 'receipts';

DROP POLICY IF EXISTS "Admin can upload receipts" ON storage.objects;
CREATE POLICY "Admin can upload receipts" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'receipts'
    AND public.is_admin()
  );

CREATE OR REPLACE FUNCTION public.admin_add_expense(
  p_driver_id uuid,
  p_vehicle_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_category text,
  p_payment_method text,
  p_paid_by text,
  p_allocation text,
  p_description text,
  p_receipt_image_url text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.expenses%ROWTYPE;
  v_vehicle_id uuid;
  v_review_status text := 'unreviewed';
  v_reviewed_by uuid := NULL;
  v_reviewed_at timestamptz := NULL;
BEGIN
  PERFORM public._require_admin();

  IF p_driver_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = p_driver_id) THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_expense_date IS NULL THEN
    RAISE EXCEPTION 'Expense date is required' USING ERRCODE = '22023';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  IF nullif(trim(coalesce(p_category, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Expense category is required' USING ERRCODE = '22023';
  END IF;

  IF p_payment_method NOT IN ('Cash', 'Card', 'Transfer') THEN
    RAISE EXCEPTION 'Invalid payment method: %', p_payment_method USING ERRCODE = '22023';
  END IF;

  IF p_paid_by NOT IN ('driver', 'company', 'office') THEN
    RAISE EXCEPTION 'Invalid paid_by: %', p_paid_by USING ERRCODE = '22023';
  END IF;

  IF p_allocation NOT IN ('Vehicle', 'Driver', 'Company') THEN
    RAISE EXCEPTION 'Invalid allocation: %', p_allocation USING ERRCODE = '22023';
  END IF;

  IF nullif(trim(coalesce(p_receipt_image_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A receipt image or document is required' USING ERRCODE = '23514';
  END IF;

  IF p_allocation = 'Vehicle' THEN
    IF p_vehicle_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.vehicles WHERE id = p_vehicle_id) THEN
      RAISE EXCEPTION 'A valid vehicle is required for vehicle expenses' USING ERRCODE = '22023';
    END IF;
    v_vehicle_id := p_vehicle_id;
  ELSE
    v_vehicle_id := NULL;
    IF p_allocation = 'Company' THEN
      v_review_status := 'company_cost';
      v_reviewed_by := auth.uid();
      v_reviewed_at := now();
    END IF;
  END IF;

  INSERT INTO public.expenses (
    driver_id,
    vehicle_id,
    allocation,
    amount,
    category,
    payment_method,
    paid_by,
    description,
    receipt_image_url,
    expense_date,
    review_status,
    reviewed_by,
    reviewed_at
  )
  VALUES (
    p_driver_id,
    v_vehicle_id,
    p_allocation,
    round(p_amount, 2),
    trim(p_category),
    p_payment_method,
    p_paid_by,
    nullif(trim(coalesce(p_description, '')), ''),
    trim(p_receipt_image_url),
    p_expense_date,
    v_review_status,
    v_reviewed_by,
    v_reviewed_at
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_expense(
  uuid, uuid, date, numeric, text, text, text, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_expense(
  uuid, uuid, date, numeric, text, text, text, text, text, text
) TO authenticated;
