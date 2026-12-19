import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchOutstandingVouchers } from '@/lib/admin/adminPanelQueries';
import type { VoucherStatusFilter } from '@/lib/admin/adminPanelTypes';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const rawStatus = sp.get('status') as VoucherStatusFilter | null;
  const status: VoucherStatusFilter =
    rawStatus && ['outstanding', 'collected', 'all'].includes(rawStatus)
      ? rawStatus
      : 'outstanding';

  try {
    const result = await fetchOutstandingVouchers({
      status,
      from: sp.get('from'),
      to: sp.get('to'),
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load vouchers' },
      { status: 500 }
    );
  }
}
