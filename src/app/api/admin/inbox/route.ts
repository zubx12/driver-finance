import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import {
  DEFAULT_ADMIN_PAGE_LIMIT,
  fetchCorrectionsData,
  fetchExpensesReviewPage,
  fetchHandoversPage,
} from '@/lib/admin/adminPanelQueries';
import type { ExpenseReviewFilter, HandoverFilter } from '@/lib/admin/adminPanelTypes';

function parsePositiveInt(val: string | null, fallback: number): number {
  const n = Number.parseInt(val ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const tab = sp.get('tab') || 'handovers';
  const page = parsePositiveInt(sp.get('page'), 1);
  const limit = parsePositiveInt(sp.get('limit'), DEFAULT_ADMIN_PAGE_LIMIT);

  try {
    if (tab === 'expenses') {
      const rawFilter = sp.get('filter') as ExpenseReviewFilter | null;
      const filter: ExpenseReviewFilter =
        rawFilter && ['unreviewed', 'company_cost', 'charged', 'all'].includes(rawFilter)
          ? rawFilter
          : 'unreviewed';
      const includeVehicles = sp.get('includeVehicles') === '1';
      return NextResponse.json(
        await fetchExpensesReviewPage({ filter, page, limit, includeVehicles })
      );
    }

    if (tab === 'corrections') {
      return NextResponse.json(await fetchCorrectionsData({ page, limit }));
    }

    const rawFilter = sp.get('filter') as HandoverFilter | null;
    const filter: HandoverFilter =
      rawFilter && ['submitted', 'confirmed', 'disputed', 'all'].includes(rawFilter)
        ? rawFilter
        : 'submitted';
    return NextResponse.json(await fetchHandoversPage({ filter, page, limit }));
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load inbox' },
      { status: 500 }
    );
  }
}
