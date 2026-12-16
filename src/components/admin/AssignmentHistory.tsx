'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { History } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { addDays } from '@/lib/dates';
import { formatSar } from '@/lib/format';

// Who drove which vehicle, and when (owner decision M3). Recorded by the
// database whenever a driver's vehicle changes; dates are kept for good.
// For vehicle views, get_vehicle_driver_history also surfaces each previous
// driver's Leaving/Left status and live unpaid dues so clearance stands out.

interface DriverRow {
  driver_id: string;
  driver_name: string | null;
  vehicle_id: string;
  vehicle_label: string | null;
  assigned_from: string;
  assigned_to: string | null; // first day NOT on the vehicle
}

interface VehicleDriverRow {
  driver_id: string;
  driver_name: string | null;
  driver_code: string | null;
  driver_status: string;
  assigned_from: string;
  assigned_to: string | null;
  running_balance: number;
  clearance_approved: boolean;
}

export function AssignmentHistory({
  vehicleId,
  driverId,
}: {
  vehicleId?: string;
  driverId?: string;
}) {
  const [driverRows, setDriverRows] = useState<DriverRow[] | null>(null);
  const [vehicleRows, setVehicleRows] = useState<VehicleDriverRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const supabase = createClient();

    if (vehicleId) {
      supabase
        .rpc('get_vehicle_driver_history', { p_vehicle_id: vehicleId })
        .then(({ data, error: err }) => {
          if (!current) return;
          if (err) setError(err.message);
          else setVehicleRows((data ?? []) as VehicleDriverRow[]);
        });
    } else {
      supabase
        .rpc('get_assignment_history', {
          p_vehicle_id: null,
          p_driver_id: driverId ?? null,
        })
        .then(({ data, error: err }) => {
          if (!current) return;
          if (err) setError(err.message);
          else setDriverRows((data ?? []) as DriverRow[]);
        });
    }

    return () => {
      current = false;
    };
  }, [vehicleId, driverId]);

  const rowsCount = vehicleId ? vehicleRows?.length ?? 0 : driverRows?.length ?? 0;
  const loading = vehicleId ? vehicleRows === null : driverRows === null;

  return (
    <Card className="border-line bg-surface rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <History className="h-4 w-4 text-navy dark:text-gold" />
          {vehicleId ? 'Driver history (Current & Previous)' : 'Vehicle history'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : loading ? (
          <p className="text-sm text-zinc-400">Loading…</p>
        ) : rowsCount === 0 ? (
          <p className="text-sm text-zinc-400">No assignments recorded yet.</p>
        ) : vehicleId && vehicleRows ? (
          <ul className="divide-y divide-line text-sm">
            {vehicleRows.map((r) => {
              const bal = Number(r.running_balance ?? 0);
              const isPrevious = r.assigned_to !== null;
              return (
                <li
                  key={`${r.driver_id}-${r.assigned_from}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Link
                      href={`/admin/drivers/${r.driver_id}`}
                      className="font-semibold text-navy dark:text-gold hover:underline truncate"
                    >
                      {r.driver_name ?? 'Unknown driver'}
                    </Link>
                    {r.driver_code && (
                      <span className="text-xs text-ink-soft tabular-nums">
                        {r.driver_code}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        r.driver_status === 'Active'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                          : r.driver_status === 'Leaving'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {r.driver_status === 'Left' && r.clearance_approved
                        ? 'Left · Cleared'
                        : r.driver_status}
                    </span>
                    {!isPrevious && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-navy/10 text-navy dark:bg-slate-800 dark:text-gold">
                        Current Driver
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {bal > 0 ? (
                      <Link
                        href={`/admin/drivers/${r.driver_id}?tab=cash`}
                        className="font-semibold text-amber-700 dark:text-amber-400 hover:underline tabular-nums"
                      >
                        Due: Driver owes {formatSar(bal)}
                      </Link>
                    ) : bal < 0 ? (
                      <Link
                        href={`/admin/drivers/${r.driver_id}?tab=cash`}
                        className="font-semibold text-navy dark:text-gold hover:underline tabular-nums"
                      >
                        Due: Company owes {formatSar(-bal)}
                      </Link>
                    ) : (
                      <span className="font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                        Cleared · SAR 0
                      </span>
                    )}
                    <span className="text-ink-soft tabular-nums">
                      {r.assigned_from} →{' '}
                      {r.assigned_to ? (
                        addDays(r.assigned_to, -1)
                      ) : (
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          now
                        </span>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {(driverRows ?? []).map((r) => (
              <li
                key={`${r.driver_id}-${r.vehicle_id}-${r.assigned_from}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <Link
                  href={`/admin/vehicles/${r.vehicle_id}`}
                  className="font-medium text-navy dark:text-gold hover:underline"
                >
                  {r.vehicle_label ?? 'Unknown vehicle'}
                </Link>
                <span className="text-zinc-500 tabular-nums">
                  {r.assigned_from} →{' '}
                  {r.assigned_to ? (
                    addDays(r.assigned_to, -1)
                  ) : (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      now
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
