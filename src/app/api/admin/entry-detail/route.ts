import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const type = sp.get('type');
  const id = sp.get('id')?.trim() ?? '';

  if ((type !== 'ride' && type !== 'expense') || !id) {
    return NextResponse.json({ message: 'Valid type (ride|expense) and id required' }, { status: 400 });
  }

  const admin = getServiceAdmin();

  if (type === 'ride') {
    const { data, error } = await admin
      .from('rides')
      .select(
        'id, ride_date, amount, payment_method, payment_status, reference, route, notes, payer_name, collected_by_name, collected_by_role, collected_at, created_at, original_amount, admin_edited_at, admin_edit_reason, drivers(name), vehicles(plate_number, make, model), payers(name)'
      )
      .eq('id', id)
      .maybeSingle();

    if (error) return NextResponse.json({ message: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ message: 'Ride not found' }, { status: 404 });

    const r = data as unknown as {
      id: string;
      ride_date: string;
      amount: number;
      payment_method: string;
      payment_status: string;
      reference: string | null;
      route: string | null;
      notes: string | null;
      payer_name: string | null;
      collected_by_name: string | null;
      collected_by_role: string | null;
      collected_at: string | null;
      created_at: string;
      original_amount: number | null;
      admin_edited_at: string | null;
      admin_edit_reason: string | null;
      drivers: { name: string } | null;
      vehicles: { plate_number: string; make: string; model: string } | null;
      payers: { name: string } | null;
    };

    return NextResponse.json({
      kind: 'ride',
      id: r.id,
      date: r.ride_date,
      createdAt: r.created_at,
      amount: Number(r.amount),
      driverName: r.drivers?.name ?? 'Unknown driver',
      vehicleLabel: r.vehicles
        ? `${r.vehicles.plate_number} · ${r.vehicles.make} ${r.vehicles.model}`
        : null,
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status,
      payerName: r.payers?.name ?? (r.payer_name?.trim() || null),
      reference: r.reference,
      route: r.route,
      notes: r.notes,
      collectedBy: r.collected_by_name,
      collectedByRole: r.collected_by_role,
      collectedAt: r.collected_at,
      originalAmount: r.original_amount != null ? Number(r.original_amount) : null,
      adminEditedAt: r.admin_edited_at,
      adminEditReason: r.admin_edit_reason,
    });
  }

  const { data, error } = await admin
    .from('expenses')
    .select(
      'id, expense_date, amount, category, description, allocation, review_status, payment_method, paid_by, receipt_image_url, created_at, original_amount, admin_edited_at, admin_edit_reason, drivers(name), vehicles!vehicle_id(plate_number, make, model), charged_vehicle:vehicles!charged_vehicle_id(plate_number, make, model)'
    )
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ message: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ message: 'Expense not found' }, { status: 404 });

  const e = data as unknown as {
    id: string;
    expense_date: string;
    amount: number;
    category: string;
    description: string | null;
    allocation: string;
    review_status: string;
    payment_method: string;
    paid_by: string;
    receipt_image_url: string;
    created_at: string;
    original_amount: number | null;
    admin_edited_at: string | null;
    admin_edit_reason: string | null;
    drivers: { name: string } | null;
    vehicles: { plate_number: string; make: string; model: string } | null;
    charged_vehicle: { plate_number: string; make: string; model: string } | null;
  };

  return NextResponse.json({
    kind: 'expense',
    id: e.id,
    date: e.expense_date,
    createdAt: e.created_at,
    amount: Number(e.amount),
    driverName: e.drivers?.name ?? 'Office / Admin',
    vehicleLabel: e.vehicles
      ? `${e.vehicles.plate_number} · ${e.vehicles.make} ${e.vehicles.model}`
      : null,
    chargedVehicleLabel: e.charged_vehicle
      ? `${e.charged_vehicle.plate_number} · ${e.charged_vehicle.make} ${e.charged_vehicle.model}`
      : null,
    category: e.category,
    description: e.description,
    allocation: e.allocation,
    reviewStatus: e.review_status,
    paymentMethod: e.payment_method,
    paidBy: e.paid_by,
    receiptUrl: e.receipt_image_url,
    originalAmount: e.original_amount != null ? Number(e.original_amount) : null,
    adminEditedAt: e.admin_edited_at,
    adminEditReason: e.admin_edit_reason,
  });
}
