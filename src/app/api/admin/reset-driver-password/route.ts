import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getServiceAdmin } from '@/lib/admin/fleetQueries';
import { validateDriverPassword } from '@/lib/auth/password';

export async function POST(request: NextRequest) {
  const { isAdmin, userId: adminUserId } = await getAdminAuth();
  if (!isAdmin) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const driverId = typeof body?.driverId === 'string' ? body.driverId.trim() : '';
  const newPassword = body?.newPassword;

  if (!driverId) {
    return NextResponse.json({ message: 'driverId is required.' }, { status: 400 });
  }

  const passwordErr = validateDriverPassword(newPassword);
  if (passwordErr) {
    return NextResponse.json({ message: passwordErr }, { status: 400 });
  }

  const admin = getServiceAdmin();
  const { data: driver, error: driverErr } = await admin
    .from('drivers')
    .select('id, name, username, status, linked_auth_id, deleted_at')
    .eq('id', driverId)
    .maybeSingle();

  if (driverErr) {
    return NextResponse.json({ message: driverErr.message }, { status: 500 });
  }
  if (!driver || driver.deleted_at) {
    return NextResponse.json({ message: 'Driver not found.' }, { status: 404 });
  }
  if (driver.status === 'Left') {
    return NextResponse.json(
      { message: 'Cannot reset password for a driver who has already left.' },
      { status: 400 }
    );
  }
  if (!driver.linked_auth_id) {
    return NextResponse.json(
      { message: 'This driver does not have an active login account.' },
      { status: 400 }
    );
  }

  const { error: authErr } = await admin.auth.admin.updateUserById(driver.linked_auth_id, {
    password: newPassword as string,
  });
  if (authErr) {
    return NextResponse.json({ message: authErr.message }, { status: 400 });
  }

  // Record audit trail without storing plaintext password.
  await admin.from('audit_log').insert({
    table_name: 'drivers',
    record_id: driverId,
    action: 'UPDATE',
    old_values: { password: 'hidden' },
    new_values: { password: 'reset by admin' },
    changed_by: adminUserId,
  });

  return NextResponse.json({
    success: true,
    driverId: driver.id,
    username: driver.username,
  });
}
