import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import {
  estimateDriverPayForPeriod,
  fetchDriverCustomRangeStatement,
  fetchVehicleCustomRangeReport,
} from '@/lib/admin/rangeReportServer';
import type { DriverStatement } from '@/lib/data/reports';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const kind = sp.get('kind') === 'driver' ? 'driver' : 'vehicle';
  const id = sp.get('id')?.trim() ?? '';
  const month = sp.get('month')?.trim() ?? '';
  const from = sp.get('from')?.trim() ?? '';
  const to = sp.get('to')?.trim() ?? '';

  if (!id) {
    return NextResponse.json({ message: 'id is required' }, { status: 400 });
  }

  if (from || to) {
    if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to) || from > to) {
      return NextResponse.json(
        { message: 'Valid from and to dates (YYYY-MM-DD, from <= to) are required' },
        { status: 400 }
      );
    }
    try {
      const payload =
        kind === 'vehicle'
          ? await fetchVehicleCustomRangeReport(id, from, to)
          : await fetchDriverCustomRangeStatement(id, from, to);
      return NextResponse.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build custom range report';
      return NextResponse.json({ message }, { status: 500 });
    }
  }

  if (!MONTH_RE.test(month)) {
    return NextResponse.json(
      { message: 'Valid month (YYYY-MM) or custom date range (from/to) is required' },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabase();
  const { data, error } =
    kind === 'vehicle'
      ? await supabase.rpc('get_vehicle_month_report', { p_vehicle_id: id, p_month: `${month}-01` })
      : await supabase.rpc('get_driver_statement', { p_driver_id: id, p_month: `${month}-01` });

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }

  if (kind === 'driver' && data) {
    const st = data as DriverStatement;
    if (st.settlement?.status === 'open' && Number(st.settlement.driver_pay) === 0) {
      const est = await estimateDriverPayForPeriod(
        id,
        st.settlement.period_start,
        st.settlement.period_end
      );
      return NextResponse.json({ ...st, live_estimated_pay: est });
    }
  }

  return NextResponse.json(data);
}
