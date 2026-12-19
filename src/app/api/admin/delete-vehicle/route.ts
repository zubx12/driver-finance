import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

export async function DELETE(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const vehicleId = typeof body?.vehicleId === 'string' ? body.vehicleId : '';
  if (!vehicleId) {
    return NextResponse.json({ message: 'vehicleId is required.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('delete_vehicle_safe', {
    p_vehicle_id: vehicleId,
  });
  if (error) return rpcErrorResponse(error);

  const result = (data ?? {}) as {
    success?: boolean;
    mode?: 'hard' | 'archive';
    vehicle_id?: string;
  };

  return NextResponse.json({
    success: true,
    mode: result.mode ?? 'archive',
    vehicleId: result.vehicle_id ?? vehicleId,
  });
}
