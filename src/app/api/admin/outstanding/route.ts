import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getAppRole } from '@/lib/auth/roles';

interface RideQueryRow {
  id: string;
  ride_date: string;
  amount: number;
  reference: string | null;
  route: string | null;
  payment_status: string;
  payer_id: string | null;
  payer_name: string | null;
  driver_id: string;
  vehicle_id: string;
  drivers: { name: string } | null;
  vehicles: { plate_number: string; make: string; model: string } | null;
  payers: { name: string } | null;
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (s) =>
          s.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    }
  );
  const { data: { user } } = await supabaseAuth.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const sp = request.nextUrl.searchParams;
  const statusParam = sp.get('status') || 'outstanding';
  const from = sp.get('from');
  const to = sp.get('to');

  let query = admin
    .from('rides')
    .select(
      'id, ride_date, amount, reference, route, payment_status, payer_id, payer_name, driver_id, vehicle_id, drivers(name), vehicles(plate_number, make, model), payers(name)'
    )
    .eq('payment_method', 'Voucher')
    .order('ride_date', { ascending: true });

  if (statusParam === 'outstanding') {
    query = query.eq('payment_status', 'Outstanding');
  } else if (statusParam === 'collected') {
    query = query.eq('payment_status', 'Collected');
  }

  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    query = query.gte('ride_date', from);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    query = query.lte('ride_date', to);
  }

  const { data: rides, error } = await query;
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  const items = ((rides ?? []) as unknown as RideQueryRow[]).map((r) => ({
    id: r.id,
    ride_date: r.ride_date,
    amount: Number(r.amount),
    reference: r.reference,
    route: r.route ?? null,
    payment_status: r.payment_status,
    payer_id: r.payer_id,
    payer_name: r.payers?.name ?? (r.payer_name?.trim() || 'Unknown Payer'),
    driver_id: r.driver_id,
    driver_name: r.drivers?.name ?? 'Unknown',
    vehicle_id: r.vehicle_id,
    vehicle_plate: r.vehicles?.plate_number ?? '',
    vehicle_make: r.vehicles?.make ?? '',
    vehicle_model: r.vehicles?.model ?? '',
  }));

  const byPayer: Record<
    string,
    { payer_id: string; payer_name: string; total: number; count: number; rides: typeof items }
  > = {};
  for (const item of items) {
    const key =
      item.payer_id ||
      (item.payer_name !== 'Unknown Payer'
        ? `name:${item.payer_name.toLowerCase()}`
        : 'no-payer');
    if (!byPayer[key]) {
      byPayer[key] = { payer_id: key, payer_name: item.payer_name, total: 0, count: 0, rides: [] };
    }
    byPayer[key].total += item.amount;
    byPayer[key].count += 1;
    byPayer[key].rides.push(item);
  }

  const byVehicle: Record<
    string,
    { vehicle_id: string; vehicle_plate: string; vehicle_name: string; total: number; count: number; driver_name: string }
  > = {};
  for (const item of items) {
    const key = item.vehicle_id;
    if (!byVehicle[key]) {
      byVehicle[key] = {
        vehicle_id: key,
        vehicle_plate: item.vehicle_plate,
        vehicle_name: `${item.vehicle_make} ${item.vehicle_model}`,
        total: 0,
        count: 0,
        driver_name: item.driver_name,
      };
    }
    byVehicle[key].total += item.amount;
    byVehicle[key].count += 1;
  }

  return NextResponse.json({
    rides: items,
    byPayer: Object.values(byPayer).sort((a, b) => b.total - a.total),
    byVehicle: Object.values(byVehicle).sort((a, b) => b.total - a.total),
    total: items.reduce((s, r) => s + r.amount, 0),
    count: items.length,
  });
}
