import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { DEFAULT_ADMIN_PAGE_LIMIT, fetchAuditLogPage } from '@/lib/admin/adminPanelQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1);
  const limit = Math.max(
    1,
    Math.min(200, Number.parseInt(sp.get('limit') ?? String(DEFAULT_ADMIN_PAGE_LIMIT), 10) || DEFAULT_ADMIN_PAGE_LIMIT)
  );

  try {
    const result = await fetchAuditLogPage({
      table: sp.get('table') ?? '',
      record: sp.get('record') ?? '',
      from: sp.get('from') ?? '',
      to: sp.get('to') ?? '',
      page,
      limit,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load audit log' },
      { status: 500 }
    );
  }
}
