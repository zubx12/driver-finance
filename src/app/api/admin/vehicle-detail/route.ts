import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const vehicleId = sp.get('vehicleId')?.trim() ?? '';
  const start = sp.get('start')?.trim() ?? '';
  const end = sp.get('end')?.trim() ?? '';
  const includeDriver = sp.get('includeDriver') === '1';

  if (!vehicleId || !start || !end) {
    return NextResponse.json({ message: 'vehicleId, start, and end are required' }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  const admin = getServiceAdmin();

  const [rangeRes, driverRes] = await Promise.all([
    supabase.rpc('get_vehicle_range_records', {
      p_vehicle_id: vehicleId,
      p_start: start,
      p_end: end,
    }),
    includeDriver
      ? admin.from('drivers').select('id, name, username').is('deleted_at', null).eq('vehicle_id', vehicleId).maybeSingle()
      : Promise.resolve({ data: undefined, error: null }),
  ]);

  if (rangeRes.error) {
    return NextResponse.json({ message: rangeRes.error.message }, { status: 500 });
  }

  if (includeDriver) {
    return NextResponse.json({
      records: rangeRes.data,
      assignedDriver: driverRes.error ? null : driverRes.data ?? null,
    });
  }

  return NextResponse.json(rangeRes.data);
}
