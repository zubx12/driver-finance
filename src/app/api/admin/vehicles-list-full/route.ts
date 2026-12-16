import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getAppRole } from '@/lib/auth/roles';

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (s) => s.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    }
  );
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { searchParams } = request.nextUrl;
  const isPaginated = searchParams.has('page') || searchParams.get('paginated') === '1';
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') ?? '50', 10) || 50));
  const search = (searchParams.get('search') ?? '').replace(/[,()*\\]/g, ' ').trim();
  const status = searchParams.get('status')?.trim() ?? 'all';

  let query = admin
    .from('vehicles')
    .select(
      'id, make, model, year, plate_number, status, drivers(id, name, username), driver_compensation(compensation_type, commission_percentage, fixed_salary_amount)',
      isPaginated ? { count: 'exact' } : undefined
    )
    .is('driver_compensation.effective_to', null);

  if (search) {
    // Also match vehicles whose currently assigned driver matches the search query
    const { data: matchingDrivers } = await admin
      .from('drivers')
      .select('vehicle_id')
      .not('vehicle_id', 'is', null)
      .or(`name.ilike.%${search}%,username.ilike.%${search}%,driver_code.ilike.%${search}%`)
      .limit(100);

    const matchedVehicleIds = Array.from(
      new Set((matchingDrivers ?? []).map((d) => d.vehicle_id).filter((v): v is string => Boolean(v)))
    );

    const baseOr = `plate_number.ilike.%${search}%,make.ilike.%${search}%,model.ilike.%${search}%`;
    query = query.or(
      matchedVehicleIds.length > 0 ? `${baseOr},id.in.(${matchedVehicleIds.join(',')})` : baseOr
    );
  }

  if (status === 'Unassigned') {
    const { data: assignedDrivers } = await admin
      .from('drivers')
      .select('vehicle_id')
      .not('vehicle_id', 'is', null);
    const assignedIds = Array.from(
      new Set((assignedDrivers ?? []).map((d) => d.vehicle_id).filter((v): v is string => Boolean(v)))
    );
    if (assignedIds.length > 0) {
      query = query.not('id', 'in', `(${assignedIds.join(',')})`);
    }
  } else if (status === 'Active' || status === 'Inactive') {
    query = query.eq('status', status);
  }

  query = query.order('make').order('plate_number');

  if (isPaginated) {
    const from = (page - 1) * limit;
    const to = page * limit - 1;
    query = query.range(from, to);
  }

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  if (!isPaginated) {
    return NextResponse.json(data ?? []);
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return NextResponse.json({ data: data ?? [], total, page, totalPages });
}
