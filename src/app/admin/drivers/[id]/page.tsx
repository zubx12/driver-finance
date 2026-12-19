import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchDriverDetailBootstrap } from '@/lib/admin/adminPanelQueries';
import { monthOf, riyadhToday } from '@/lib/dates';
import type { DriverLiveBalance, DriverRangeRecords } from '@/lib/data/dailyLedger';
import type { DriverDetailProfile } from '@/lib/admin/adminPanelTypes';
import { DriverDetailClient } from '@/components/admin/screens/DriverDetailClient';

export const dynamic = 'force-dynamic';

export default async function DriverDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const today = riyadhToday();

  const rawMonth = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month)
    ? sp.month
    : today.slice(0, 7);
  const monthBounds = monthOf(`${rawMonth}-01`);

  const rawFrom = typeof sp.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : null;
  const rawTo = typeof sp.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : null;
  const start = rawFrom && rawTo && rawFrom <= rawTo ? rawFrom : monthBounds.start;
  const cappedEnd = rawFrom && rawTo && rawFrom <= rawTo ? rawTo : monthBounds.end;
  const end = cappedEnd > today ? today : cappedEnd;
  const tab = typeof sp.tab === 'string' ? sp.tab : undefined;

  let initialProfile: DriverDetailProfile | undefined;
  let initialLiveBalance: DriverLiveBalance | null = null;
  let initialRangeRecords: DriverRangeRecords | null = null;

  if (await isAdminRequest()) {
    try {
      const boot = await fetchDriverDetailBootstrap({
        driverId: id,
        month: rawMonth,
        start,
        end,
      });
      initialProfile = boot.profile;
      initialLiveBalance = boot.liveBalance as DriverLiveBalance | null;
      initialRangeRecords = boot.rangeRecords as DriverRangeRecords | null;
    } catch {
      // Client handles missing/failed driver gracefully
    }
  }

  return (
    <DriverDetailClient
      driverId={id}
      initialMonth={rawMonth}
      initialStart={start}
      initialEnd={end}
      initialTab={tab}
      initialProfile={initialProfile}
      initialLiveBalance={initialLiveBalance}
      initialRangeRecords={initialRangeRecords}
    />
  );
}
