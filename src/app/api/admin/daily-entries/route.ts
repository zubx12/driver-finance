import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { DEFAULT_ADMIN_PAGE_LIMIT, fetchDailyEntriesPage } from '@/lib/admin/adminPanelQueries';
import type { DailyTrxType } from '@/lib/admin/adminPanelTypes';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const rawFilter = sp.get('filter') as DailyTrxType | null;
  const filter: DailyTrxType =
    rawFilter && ['All', 'Ride', 'Expense'].includes(rawFilter) ? rawFilter : 'All';
  const search = sp.get('search') ?? '';
  const page = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1);
  const limit = Math.max(
    1,
    Math.min(200, Number.parseInt(sp.get('limit') ?? String(DEFAULT_ADMIN_PAGE_LIMIT), 10) || DEFAULT_ADMIN_PAGE_LIMIT)
  );

  try {
    return NextResponse.json(await fetchDailyEntriesPage({ filter, search, page, limit }));
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load daily entries' },
      { status: 500 }
    );
  }
}
