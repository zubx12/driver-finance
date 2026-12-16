-- =============================================================================
-- Custom Calendar Date-Range Records RPCs (Driver & Vehicle Pages)
-- =============================================================================
-- Lets the Admin Driver Profile and Vehicle Detail pages query arbitrary custom
-- calendar ranges (From -> To, up to 366 days) cleanly in one database call,
-- returning summary totals, daily ride bookings with payment status, and expenses.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_driver_range_records(
  p_driver_id uuid,
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rides jsonb;
  v_expenses jsonb;
  v_rides_count integer;
  v_cash_rides integer;
  v_voucher_rides integer;
  v_total_revenue numeric(12,2);
  v_cash_revenue numeric(12,2);
  v_voucher_revenue numeric(12,2);
  v_other_revenue numeric(12,2);
  v_vouchers_outstanding numeric(12,2);
  v_expenses_total numeric(12,2);
  v_expenses_driver numeric(12,2);
  v_handovers_confirmed numeric(12,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'Invalid date range: start date must be on or before end date.' USING ERRCODE = '22023';
  END IF;
  IF (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'Date range cannot exceed 366 days.' USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE r.payment_method = 'Cash')::integer,
    count(*) FILTER (WHERE r.payment_method = 'Voucher')::integer,
    coalesce(sum(r.amount), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Cash'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method NOT IN ('Cash', 'Voucher')), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher' AND r.payment_status = 'Outstanding'), 0)
  INTO
    v_rides_count, v_cash_rides, v_voucher_rides,
    v_total_revenue, v_cash_revenue, v_voucher_revenue, v_other_revenue, v_vouchers_outstanding
  FROM public.rides r
  WHERE r.driver_id = p_driver_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT
    coalesce(sum(e.amount), 0),
    coalesce(sum(e.amount) FILTER (WHERE e.paid_by = 'driver'), 0)
  INTO v_expenses_total, v_expenses_driver
  FROM public.expenses e
  WHERE e.driver_id = p_driver_id
    AND e.expense_date BETWEEN p_start AND p_end;

  SELECT coalesce(sum(h.amount), 0)
  INTO v_handovers_confirmed
  FROM public.cash_handovers h
  WHERE h.driver_id = p_driver_id
    AND h.status = 'confirmed'
    AND h.handover_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'ride_date', r.ride_date,
      'amount', r.amount,
      'payment_method', r.payment_method,
      'payment_status', r.payment_status,
      'payer_name', p.name,
      'vehicle_plate', v.plate_number,
      'reference', r.reference
    )
    ORDER BY r.ride_date DESC, r.created_at DESC
  ), '[]'::jsonb)
  INTO v_rides
  FROM public.rides r
  LEFT JOIN public.payers p ON p.id = r.payer_id
  LEFT JOIN public.vehicles v ON v.id = r.vehicle_id
  WHERE r.driver_id = p_driver_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'expense_date', e.expense_date,
      'amount', e.amount,
      'category', e.category,
      'payment_method', e.payment_method,
      'paid_by', e.paid_by,
      'allocation', e.allocation,
      'vehicle_plate', v.plate_number,
      'description', e.description,
      'receipt_image_url', e.receipt_image_url
    )
    ORDER BY e.expense_date DESC, e.created_at DESC
  ), '[]'::jsonb)
  INTO v_expenses
  FROM public.expenses e
  LEFT JOIN public.vehicles v ON v.id = e.vehicle_id
  WHERE e.driver_id = p_driver_id
    AND e.expense_date BETWEEN p_start AND p_end;

  RETURN jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'summary', jsonb_build_object(
      'rides_count', v_rides_count,
      'cash_rides', v_cash_rides,
      'voucher_rides', v_voucher_rides,
      'total_revenue', v_total_revenue,
      'cash_revenue', v_cash_revenue,
      'voucher_revenue', v_voucher_revenue,
      'other_revenue', v_other_revenue,
      'vouchers_outstanding', v_vouchers_outstanding,
      'expenses_total', v_expenses_total,
      'expenses_paid_by_driver', v_expenses_driver,
      'handovers_confirmed', v_handovers_confirmed
    ),
    'rides', v_rides,
    'expenses', v_expenses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_driver_range_records(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_driver_range_records(uuid, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_vehicle_range_records(
  p_vehicle_id uuid,
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vehicle jsonb;
  v_rides jsonb;
  v_expenses jsonb;
  v_rides_count integer;
  v_cash_rides integer;
  v_voucher_rides integer;
  v_total_revenue numeric(12,2);
  v_cash_revenue numeric(12,2);
  v_voucher_revenue numeric(12,2);
  v_other_revenue numeric(12,2);
  v_vouchers_outstanding numeric(12,2);
  v_expenses_total numeric(12,2);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'Invalid date range: start date must be on or before end date.' USING ERRCODE = '22023';
  END IF;
  IF (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'Date range cannot exceed 366 days.' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'id', v.id,
    'make', v.make,
    'model', v.model,
    'year', v.year,
    'plate_number', v.plate_number,
    'status', v.status
  )
  INTO v_vehicle
  FROM public.vehicles v
  WHERE v.id = p_vehicle_id;

  IF v_vehicle IS NULL THEN
    RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE r.payment_method = 'Cash')::integer,
    count(*) FILTER (WHERE r.payment_method = 'Voucher')::integer,
    coalesce(sum(r.amount), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Cash'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher'), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method NOT IN ('Cash', 'Voucher')), 0),
    coalesce(sum(r.amount) FILTER (WHERE r.payment_method = 'Voucher' AND r.payment_status = 'Outstanding'), 0)
  INTO
    v_rides_count, v_cash_rides, v_voucher_rides,
    v_total_revenue, v_cash_revenue, v_voucher_revenue, v_other_revenue, v_vouchers_outstanding
  FROM public.rides r
  WHERE r.vehicle_id = p_vehicle_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(sum(e.amount), 0)
  INTO v_expenses_total
  FROM public.expenses e
  WHERE (
    e.vehicle_id = p_vehicle_id
    OR (e.review_status = 'charged' AND e.charged_vehicle_id = p_vehicle_id)
  )
    AND e.expense_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'ride_date', r.ride_date,
      'amount', r.amount,
      'payment_method', r.payment_method,
      'payment_status', r.payment_status,
      'payer_name', p.name,
      'driver_name', d.name,
      'driver_code', d.driver_code,
      'reference', r.reference
    )
    ORDER BY r.ride_date DESC, r.created_at DESC
  ), '[]'::jsonb)
  INTO v_rides
  FROM public.rides r
  LEFT JOIN public.payers p ON p.id = r.payer_id
  LEFT JOIN public.drivers d ON d.id = r.driver_id
  WHERE r.vehicle_id = p_vehicle_id
    AND r.ride_date BETWEEN p_start AND p_end;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'expense_date', e.expense_date,
      'amount', e.amount,
      'category', e.category,
      'payment_method', e.payment_method,
      'paid_by', e.paid_by,
      'allocation', e.allocation,
      'driver_name', d.name,
      'description', e.description,
      'receipt_image_url', e.receipt_image_url
    )
    ORDER BY e.expense_date DESC, e.created_at DESC
  ), '[]'::jsonb)
  INTO v_expenses
  FROM public.expenses e
  LEFT JOIN public.drivers d ON d.id = e.driver_id
  WHERE (
    e.vehicle_id = p_vehicle_id
    OR (e.review_status = 'charged' AND e.charged_vehicle_id = p_vehicle_id)
  )
    AND e.expense_date BETWEEN p_start AND p_end;

  RETURN jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'vehicle', v_vehicle,
    'summary', jsonb_build_object(
      'rides_count', v_rides_count,
      'cash_rides', v_cash_rides,
      'voucher_rides', v_voucher_rides,
      'total_revenue', v_total_revenue,
      'cash_revenue', v_cash_revenue,
      'voucher_revenue', v_voucher_revenue,
      'other_revenue', v_other_revenue,
      'vouchers_outstanding', v_vouchers_outstanding,
      'expenses_total', v_expenses_total,
      'net_revenue', v_total_revenue - v_expenses_total
    ),
    'rides', v_rides,
    'expenses', v_expenses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_vehicle_range_records(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vehicle_range_records(uuid, date, date) TO authenticated;
