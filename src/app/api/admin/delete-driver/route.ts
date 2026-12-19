import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

export async function DELETE(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const driverId = typeof body?.driverId === 'string' ? body.driverId : '';
  if (!driverId) {
    return NextResponse.json({ message: 'driverId is required.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('delete_driver_safe', {
    p_driver_id: driverId,
  });
  if (error) return rpcErrorResponse(error);

  const result = (data ?? {}) as {
    success?: boolean;
    mode?: 'hard' | 'archive';
    driver_id?: string;
    linked_auth_id?: string | null;
  };

  // Permanently revoke/remove the driver's Supabase Auth account if linked.
  if (result.linked_auth_id) {
    try {
      const admin = getServiceAdmin();
      await admin.auth.admin.deleteUser(result.linked_auth_id);
    } catch {
      // Non-fatal: driver row is already deleted/archived and my_driver_id() blocks access.
    }
  }

  return NextResponse.json({
    success: true,
    mode: result.mode ?? 'archive',
    driverId: result.driver_id ?? driverId,
  });
}
