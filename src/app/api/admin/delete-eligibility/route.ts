import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const { searchParams } = request.nextUrl;
  const type = searchParams.get('type');
  const id = searchParams.get('id');

  if (!id || (type !== 'driver' && type !== 'vehicle')) {
    return NextResponse.json(
      { message: 'Query params type (driver|vehicle) and id are required.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const fn =
    type === 'driver' ? 'check_driver_delete_eligibility' : 'check_vehicle_delete_eligibility';
  const args = type === 'driver' ? { p_driver_id: id } : { p_vehicle_id: id };

  const { data, error } = await supabase.rpc(fn, args);
  if (error) return rpcErrorResponse(error);

  return NextResponse.json(data);
}
