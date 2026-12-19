import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';
import { addDays, riyadhToday } from '@/lib/dates';
import { sendPushToDriver } from '@/lib/push/sendDriverPush';

/**
 * Daily automated missing-ride reminder job (Vercel Cron: 0 17 * * * = 8:00 PM Riyadh UTC+3).
 * Notifies only Active drivers with a push subscription who have no rides in the last 3+ days
 * and have not already been reminded today.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const authorizedCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!authorizedCron && !(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const today = riyadhToday();
  const cutoff3d = addDays(today, -2); // No rides today, yesterday, or 2 days ago => 3+ days missing
  const admin = getServiceAdmin();

  const { data: subs, error: subErr } = await admin
    .from('driver_push_subscriptions')
    .select('driver_id');

  if (subErr) {
    return NextResponse.json({ message: subErr.message }, { status: 500 });
  }

  const subscribedDriverIds = Array.from(
    new Set((subs ?? []).map((s) => s.driver_id as string).filter(Boolean))
  );
  if (subscribedDriverIds.length === 0) {
    return NextResponse.json({ checked: 0, notified: 0, date: today });
  }

  const [{ data: drivers }, { data: recentSummaries }] = await Promise.all([
    admin
      .from('drivers')
      .select('id, name, status, created_at, last_reminded_at, deleted_at')
      .in('id', subscribedDriverIds)
      .eq('status', 'Active')
      .is('deleted_at', null),
    admin
      .from('daily_summary')
      .select('driver_id')
      .in('driver_id', subscribedDriverIds)
      .gte('summary_date', cutoff3d)
      .gt('total_revenue', 0),
  ]);

  const activeRecently = new Set(
    (recentSummaries ?? []).map((r) => r.driver_id as string)
  );

  let notified = 0;
  let skipped = 0;

  for (const d of drivers ?? []) {
    const id = d.id as string;
    const joinedDay = ((d.created_at as string) || '').slice(0, 10);
    if (d.last_reminded_at === today || activeRecently.has(id) || (joinedDay && joinedDay > cutoff3d)) {
      skipped += 1;
      continue;
    }

    const res = await sendPushToDriver({
      driverId: id,
      title: 'Reminder: Add Your Rides',
      body: 'You have not logged rides recently. Tap here to add your rides before the 7-day lock.',
      url: '/driver/add-ride',
    });
    if (res.sent > 0) notified += 1;
  }

  return NextResponse.json({
    date: today,
    checked: (drivers ?? []).length,
    notified,
    skipped,
  });
}
