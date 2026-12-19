import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_FLEET_PAGE_LIMIT,
  fetchDriversPage,
  isAdminRequest,
} from '@/lib/admin/fleetQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const page = parseInt(searchParams.get('page') ?? '1', 10) || 1;
  const limit =
    parseInt(searchParams.get('limit') ?? String(DEFAULT_FLEET_PAGE_LIMIT), 10) ||
    DEFAULT_FLEET_PAGE_LIMIT;
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? '';
  const assigned = searchParams.get('assigned') ?? 'all';

  try {
    const result = await fetchDriversPage({ page, limit, search, status, assigned });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { message: e instanceof Error ? e.message : 'Failed to load drivers' },
      { status: 500 }
    );
  }
}
