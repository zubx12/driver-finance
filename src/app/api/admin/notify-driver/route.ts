import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';
import { sendPushToDriver } from '@/lib/push/sendDriverPush';

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const driverId = typeof body?.driverId === 'string' ? body.driverId.trim() : '';
  const title =
    typeof body?.title === 'string' && body.title.trim()
      ? body.title.trim()
      : 'Ride Reminder · Driver Finance';
  const message =
    typeof body?.message === 'string' && body.message.trim()
      ? body.message.trim()
      : 'Please log your missing daily rides in the Driver Finance app.';
  const url = typeof body?.url === 'string' && body.url.trim() ? body.url.trim() : '/driver/add-ride';

  if (!driverId) {
    return NextResponse.json({ message: 'driverId is required.' }, { status: 400 });
  }

  const admin = getServiceAdmin();
  const { data: driver } = await admin
    .from('drivers')
    .select('id, name, status, deleted_at')
    .eq('id', driverId)
    .maybeSingle();

  if (!driver || driver.deleted_at) {
    return NextResponse.json({ message: 'Driver not found.' }, { status: 404 });
  }
  if (driver.status !== 'Active') {
    return NextResponse.json(
      { message: `Cannot send ride reminder to ${driver.status} driver.` },
      { status: 400 }
    );
  }

  const result = await sendPushToDriver({
    driverId,
    title,
    body: message,
    url,
  });

  if (!result.configured) {
    return NextResponse.json(
      { message: 'Push notifications are not configured on the server yet (missing VAPID keys).' },
      { status: 503 }
    );
  }

  if (result.sent === 0) {
    return NextResponse.json(
      {
        message: `${driver.name} has not turned on Phone Reminders yet. Use WhatsApp Remind instead.`,
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    sent: result.sent,
    driverName: driver.name,
  });
}
