import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_FLEET_PAGE_LIMIT,
  fetchVehiclesList,
  isAdminRequest,
} from '@/lib/admin/fleetQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const isPaginated = searchParams.has('page') || searchParams.get('paginated') === '1';
  const page = parseInt(searchParams.get('page') ?? '1', 10) || 1;
  const limit =
    parseInt(searchParams.get('limit') ?? String(DEFAULT_FLEET_PAGE_LIMIT), 10) ||
    DEFAULT_FLEET_PAGE_LIMIT;
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? 'all';

  try {
    const result = await fetchVehiclesList({
      paginated: isPaginated,
      page,
      limit,
      search,
      status,
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { message: e instanceof Error ? e.message : 'Failed to load vehicles' },
      { status: 500 }
    );
  }
}
