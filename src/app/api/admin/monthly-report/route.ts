import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const kind = sp.get('kind') === 'driver' ? 'driver' : 'vehicle';
  const id = sp.get('id')?.trim() ?? '';
  const month = sp.get('month')?.trim() ?? '';

  if (!id || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ message: 'Valid id and month (YYYY-MM) are required' }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  const { data, error } =
    kind === 'vehicle'
      ? await supabase.rpc('get_vehicle_month_report', { p_vehicle_id: id, p_month: `${month}-01` })
      : await supabase.rpc('get_driver_statement', { p_driver_id: id, p_month: `${month}-01` });

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }
  return NextResponse.json(data);
}
