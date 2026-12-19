import { NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchRealtimeBootstrap } from '@/lib/admin/adminPanelQueries';

export async function GET() {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  try {
    return NextResponse.json(await fetchRealtimeBootstrap());
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to bootstrap realtime state' },
      { status: 500 }
    );
  }
}
