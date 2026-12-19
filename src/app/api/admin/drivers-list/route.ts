import { NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';

export async function GET() {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }
  const admin = getServiceAdmin();
  const { data, error } = await admin
    .from('drivers')
    .select('id, name, username, vehicle_id')
    .is('deleted_at', null)
    .eq('status', 'Active')
    .order('name');

  if (error) return NextResponse.json({ message: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}