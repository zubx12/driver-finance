import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchDriverDetailBootstrap } from '@/lib/admin/adminPanelQueries';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const action = sp.get('action') ?? 'profile';
  const driverId = sp.get('driverId')?.trim() ?? '';
  if (!driverId) {
    return NextResponse.json({ message: 'driverId is required' }, { status: 400 });
  }

  const supabase = await createServerSupabase();

  if (action === 'bootstrap') {
    const month = sp.get('month')?.trim() ?? '';
    const start = sp.get('start')?.trim() ?? '';
    const end = sp.get('end')?.trim() ?? '';
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !start || !end) {
      return NextResponse.json({ message: 'month, start, and end are required' }, { status: 400 });
    }
    try {
      const boot = await fetchDriverDetailBootstrap({ driverId, month, start, end });
      return NextResponse.json(boot);
    } catch (err) {
      return NextResponse.json(
        { message: err instanceof Error ? err.message : 'Driver could not be loaded.' },
        { status: 500 }
      );
    }
  }

  if (action === 'live-balance') {
    const { data, error } = await supabase.rpc('get_driver_live_balance', { p_driver_id: driverId });
    if (error) return NextResponse.json({ message: error.message }, { status: 500 });
    return NextResponse.json(data);
  }

  if (action === 'range') {
    const start = sp.get('start')?.trim() ?? '';
    const end = sp.get('end')?.trim() ?? '';
    if (!start || !end) return NextResponse.json({ message: 'start and end required' }, { status: 400 });
    const { data, error } = await supabase.rpc('get_driver_range_records', {
      p_driver_id: driverId,
      p_start: start,
      p_end: end,
    });
    if (error) return NextResponse.json({ message: error.message }, { status: 500 });
    return NextResponse.json(data);
  }

  const month = sp.get('month')?.trim() ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ message: 'month (YYYY-MM) required' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('get_driver_profile', {
    p_driver_id: driverId,
    p_month: `${month}-01`,
  });
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });
  return NextResponse.json(data);
}
