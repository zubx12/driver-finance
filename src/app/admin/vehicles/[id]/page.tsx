import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchVehicleDetailBootstrap } from '@/lib/admin/adminPanelQueries';
import { monthOf, riyadhToday } from '@/lib/dates';
import type { VehicleRangeRecords } from '@/lib/data/dailyLedger';
import { VehicleDetailClient } from '@/components/admin/screens/VehicleDetailClient';

export const dynamic = 'force-dynamic';

export default async function VehicleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const today = riyadhToday();

  const rawFrom = typeof sp.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : null;
  const rawTo = typeof sp.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : null;
  const start = rawFrom && rawTo && rawFrom <= rawTo ? rawFrom : monthOf(today).start;
  const cappedEnd = rawFrom && rawTo && rawFrom <= rawTo ? rawTo : today;
  const end = cappedEnd > today ? today : cappedEnd;

  let initialRecords: VehicleRangeRecords | null | undefined;
  let initialAssignedDriver: { id: string; name: string; username: string | null } | null = null;

  if (await isAdminRequest()) {
    try {
      const boot = await fetchVehicleDetailBootstrap({ vehicleId: id, start, end });
      initialRecords = (boot.records as VehicleRangeRecords | null) ?? null;
      initialAssignedDriver = boot.assignedDriver;
    } catch {
      // Client handles retry cleanly
    }
  }

  return (
    <VehicleDetailClient
      vehicleId={id}
      initialStart={start}
      initialEnd={end}
      initialRecords={initialRecords}
      initialAssignedDriver={initialAssignedDriver}
    />
  );
}
