import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchOverviewDashboard } from '@/lib/admin/adminPanelQueries';
import type { OverviewPeriod } from '@/lib/admin/adminPanelTypes';

const PERIODS: OverviewPeriod[] = ['this_week', 'this_month', 'last_month'];

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const raw = request.nextUrl.searchParams.get('period') as OverviewPeriod | null;
  const period: OverviewPeriod = raw && PERIODS.includes(raw) ? raw : 'this_month';

  try {
    const data = await fetchOverviewDashboard(period);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load dashboard' },
      { status: 500 }
    );
  }
}
