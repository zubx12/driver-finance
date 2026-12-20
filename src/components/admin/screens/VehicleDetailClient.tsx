'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Banknote,
  Car,
  ChevronLeft,
  Clock,
  Receipt,
  Scale,
  Settings,
  Trash2,
} from 'lucide-react';
import { AssignmentHistory } from '@/components/admin/AssignmentHistory';
import { DailyBookingsTable } from '@/components/admin/DailyBookingsTable';
import { DateRangePicker } from '@/components/admin/DateRangePicker';
import { DeleteEntityModal } from '@/components/admin/DeleteEntityModal';
import { LedgerPrintFooter, LedgerPrintHeader } from '@/components/admin/LedgerPrintHeader';
import { LedgerPrintOptionsModal } from '@/components/admin/LedgerPrintOptionsModal';
import { VoucherPrintSheet } from '@/components/admin/VoucherPrintSheet';
import { AdminAddExpenseModal } from '@/components/admin/AdminAddExpenseModal';
import { LedgerActionsMenu } from '@/components/admin/LedgerActionsMenu';
import { ReceiptModal } from '@/components/admin/ReceiptModal';
import {
  SearchableDriverPicker,
  type DriverPickerValue,
} from '@/components/admin/SearchableDriverPicker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';
import {
  applyLedgerPrintConfig,
  fetchVehicleRangeRecords,
  groupRangeEntriesByDriver,
  vehicleRangeCsv,
  vouchersRangeCsv,
  type LedgerPrintConfig,
  type VehicleRangeRecords,
} from '@/lib/data/rangeReports';
import { formatRangeLabel } from '@/lib/data/dailyLedger';
import { downloadCsv } from '@/lib/csv';
import { monthOf, riyadhToday, type DateRange } from '@/lib/dates';
import { formatAmount, formatSar } from '@/lib/format';

export function VehicleDetailClient({
  vehicleId,
  initialStart,
  initialEnd,
  initialRecords,
  initialAssignedDriver,
}: {
  vehicleId: string;
  initialStart?: string;
  initialEnd?: string;
  initialRecords?: VehicleRangeRecords | null;
  initialAssignedDriver?: DriverPickerValue | null;
}) {
  const today = riyadhToday();

  const [range, setRange] = useState<DateRange>(() => {
    if (
      initialStart &&
      initialEnd &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialStart) &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialEnd) &&
      initialStart <= initialEnd
    ) {
      return { start: initialStart, end: initialEnd > today ? today : initialEnd };
    }
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const from = sp.get('from');
      const to = sp.get('to');
      if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
        return { start: from, end: to > today ? today : to };
      }
    }
    return { start: monthOf(today).start, end: today };
  });

  const [printMode, setPrintMode] = useState<'ledger' | 'vouchers'>('ledger');
  const [printOptionsOpen, setPrintOptionsOpen] = useState(false);
  const [activePrintConfig, setActivePrintConfig] = useState<LedgerPrintConfig | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const rangeKey = `${vehicleId}:${range.start}:${range.end}:${reloadTick}`;
  const seededRangeKeyRef = useRef<string | null>(
    initialRecords ? `${vehicleId}:${range.start}:${range.end}:0` : null
  );
  const [rangeState, setRangeState] = useState<{
    key: string;
    vehicle: VehicleRangeRecords['vehicle'] | null;
    records: VehicleRangeRecords | null;
    error: string | null;
  }>(() =>
    initialRecords
      ? {
          key: `${vehicleId}:${range.start}:${range.end}:0`,
          vehicle: initialRecords.vehicle,
          records: initialRecords,
          error: null,
        }
      : { key: '', vehicle: null, records: null, error: null }
  );
  const records = rangeState.records;
  const vehicle = rangeState.vehicle ?? records?.vehicle ?? null;
  const error = rangeState.error;
  const loading = rangeState.key !== rangeKey;
  const [actionError, setActionError] = useState<string | null>(null);
  const [assignedDriver, setAssignedDriver] = useState<DriverPickerValue | null>(
    initialAssignedDriver ?? null
  );
  const [assigningDriver, setAssigningDriver] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const driverLoadedRef = useRef(initialRecords !== undefined);

  const handleAssignDriver = async (driver: DriverPickerValue | null) => {
    const prev = assignedDriver;
    setAssigningDriver(true);
    setActionError(null);
    setAssignedDriver(driver);
    try {
      const res = await fetch('/api/admin/assign-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicle_id: vehicleId, driver_id: driver?.id ?? null }),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Could not assign driver.'));
      }
      setHistoryTick((t) => t + 1);
      toast.success(
        driver ? `${driver.name} assigned to vehicle` : 'Driver unassigned from vehicle'
      );
    } catch (e) {
      setAssignedDriver(prev);
      const msg = e instanceof Error ? e.message : 'Could not assign driver.';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setAssigningDriver(false);
    }
  };

  const changeRange = (next: DateRange) => {
    setRange(next);
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}?from=${next.start}&to=${next.end}`
    );
  };

  useEffect(() => {
    const onAfterPrint = () => {
      setPrintMode('ledger');
      setActivePrintConfig(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const triggerPrintWithConfig = (cfg: LedgerPrintConfig | null) => {
    setActivePrintConfig(cfg);
    setPrintMode('ledger');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.print());
    });
  };

  const triggerPrintVouchers = () => {
    setActivePrintConfig(null);
    setPrintMode('vouchers');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.print());
    });
  };

  useEffect(() => {
    if (!vehicleId) return;
    const key = `${vehicleId}:${range.start}:${range.end}:${reloadTick}`;
    if (seededRangeKeyRef.current === key) {
      seededRangeKeyRef.current = null;
      return;
    }
    let active = true;
    const needDriver = !driverLoadedRef.current;
    if (needDriver) {
      const qs = new URLSearchParams({
        vehicleId,
        start: range.start,
        end: range.end,
        includeDriver: '1',
      });
      fetch(`/api/admin/vehicle-detail?${qs.toString()}`)
        .then(async (res) => {
          const body = await res.json();
          if (!res.ok) throw new Error(body?.message ?? 'Vehicle records could not be loaded.');
          return body as { records: VehicleRangeRecords; assignedDriver: DriverPickerValue | null };
        })
        .then((res) => {
          if (!active) return;
          driverLoadedRef.current = true;
          setAssignedDriver(res.assignedDriver);
          setRangeState({ key, vehicle: res.records.vehicle, records: res.records, error: null });
        })
        .catch((e) => {
          if (!active) return;
          setRangeState((prev) => ({
            key,
            vehicle: prev.vehicle,
            records: null,
            error: e instanceof Error ? e.message : 'Vehicle records could not be loaded.',
          }));
        });
    } else {
      fetchVehicleRangeRecords(vehicleId, range.start, range.end, reloadTick > 0)
        .then((res) => {
          if (!active) return;
          setRangeState({ key, vehicle: res.vehicle, records: res, error: null });
        })
        .catch((e) => {
          if (!active) return;
          setRangeState((prev) => ({
            key,
            vehicle: prev.vehicle,
            records: null,
            error: e instanceof Error ? e.message : 'Vehicle records could not be loaded.',
          }));
        });
    }
    return () => { active = false; };
  }, [vehicleId, range.start, range.end, reloadTick]);

  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const openReceipt = (path: string) => {
    setActionError(null);
    setReceiptPath(path);
  };

  const exportCsv = () => {
    if (!records) return;
    const label = `${records.vehicle.make} ${records.vehicle.model} (${records.vehicle.plate_number})`;
    const safePlate = records.vehicle.plate_number.replace(/[^A-Za-z0-9_-]/g, '-');
    downloadCsv(
      `vehicle-ledger-${safePlate}-${range.start}-to-${range.end}.csv`,
      vehicleRangeCsv(label, range, records)
    );
  };

  const exportVouchersCsv = () => {
    if (!records) return;
    const label = `${records.vehicle.make} ${records.vehicle.model} (${records.vehicle.plate_number})`;
    const safePlate = records.vehicle.plate_number.replace(/[^A-Za-z0-9_-]/g, '-');
    downloadCsv(
      `vehicle-vouchers-${safePlate}-${range.start}-to-${range.end}.csv`,
      vouchersRangeCsv(`Vehicle Vouchers — ${label}`, range, records.rides)
    );
  };

  if (error && !vehicle) {
    return (
      <div className="max-w-7xl mx-auto p-6 space-y-4">
        <Link href="/admin/vehicles" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
          <ChevronLeft className="h-4 w-4" />
          Back to Vehicles
        </Link>
        <div role="alert" className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700 dark:bg-red-950/20 dark:border-red-800 dark:text-red-400">
          {error}
        </div>
      </div>
    );
  }

  const s = records?.summary;

  return (
    <div className="space-y-6 max-w-7xl mx-auto print:space-y-4">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-4">
          <Link href="/admin/vehicles" className="print:hidden">
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl border-line">
              <ChevronLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              {vehicle ? `${vehicle.make} ${vehicle.model}` : 'Vehicle Records'}
            </h1>
            {vehicle && (
              <p className="text-ink-soft text-sm flex flex-wrap items-center gap-2 mt-0.5">
                <span className="font-semibold text-ink">{vehicle.plate_number}</span>
                {vehicle.year && <span>· {vehicle.year}</span>}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                    vehicle.status?.toLowerCase() === 'active'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {vehicle.status}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink-soft hidden sm:inline">Driver:</span>
            <SearchableDriverPicker
              currentDriver={assignedDriver}
              disabled={assigningDriver}
              onSelect={handleAssignDriver}
            />
          </div>
          <LedgerActionsMenu
            disabled={!records || loading}
            hasVouchers={Boolean(records?.rides.some((r) => r.payment_method === 'Voucher'))}
            onExportCsv={exportCsv}
            onOpenPrintOptions={() => setPrintOptionsOpen(true)}
            onPrintLedger={() => triggerPrintWithConfig(null)}
            onPrintVouchers={triggerPrintVouchers}
            onExportVouchersCsv={exportVouchersCsv}
          />
          <AdminAddExpenseModal
            defaultVehicleId={vehicleId}
            onCreated={() => setReloadTick((t) => t + 1)}
          />
          <Link href={`/admin/vehicles/${vehicleId}/setup`}>
            <Button variant="outline" className="h-9 gap-1.5 rounded-lg border-line text-xs font-semibold">
              <Settings className="h-3.5 w-3.5" />
              Pay Setup
            </Button>
          </Link>
          {vehicle && (
            <Button
              type="button"
              variant="outline"
              aria-label="Delete vehicle"
              title="Delete vehicle (all dues clear required)"
              onClick={() => setDeleteOpen(true)}
              className="h-9 gap-1.5 rounded-lg border-danger/40 text-xs font-semibold text-danger hover:bg-red-50 hover:text-danger dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          )}
        </div>
      </header>

      <DateRangePicker range={range} onChange={changeRange} />

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {actionError && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {actionError}
        </div>
      )}

      {loading && !records ? (
        <div className="space-y-4">
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-24 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
            ))}
          </div>
          <div className="h-64 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
        </div>
      ) : (
        records &&
        s && (
          <>
            {printMode === 'vouchers' && (
              <VoucherPrintSheet
                title="VEHICLE VOUCHER STATEMENT"
                start={range.start}
                end={range.end}
                details={[
                  {
                    label: 'Vehicle',
                    primary: `${records.vehicle.make} ${records.vehicle.model}`,
                    secondary: records.vehicle.year ? `Year: ${records.vehicle.year}` : null,
                  },
                  {
                    label: 'Plate & Status',
                    primary: records.vehicle.plate_number,
                    secondary: `Status: ${records.vehicle.status}`,
                  },
                  {
                    label: 'Driver(s) in Period',
                    primary:
                      Array.from(
                        new Set(
                          records.rides
                            .filter((r) => r.payment_method === 'Voucher')
                            .map((r) => r.driver_name)
                            .filter((x): x is string => Boolean(x))
                        )
                      ).join(', ') || 'No voucher activity',
                    secondary: `${s.voucher_rides} voucher${s.voucher_rides === 1 ? '' : 's'}`,
                  },
                ]}
                rides={records.rides}
                showDriver
              />
            )}

            <div className={printMode === 'vouchers' ? 'print:hidden space-y-6' : 'space-y-6'}>
              {activePrintConfig?.orientation === 'landscape' && (
                <style media="print">{`@page { size: A4 landscape; margin: 10mm; }`}</style>
              )}
              {activePrintConfig?.orientation === 'portrait' && (
                <style media="print">{`@page { size: A4 portrait; margin: 10mm; }`}</style>
              )}

              {printMode === 'ledger' && (() => {
                const applied = activePrintConfig
                  ? applyLedgerPrintConfig(records.rides, records.expenses, activePrintConfig)
                  : null;
                const activeRides = applied ? applied.rides : records.rides;
                const activeExpenses = applied ? applied.expenses : records.expenses;
                const segs = groupRangeEntriesByDriver(activeRides, activeExpenses);
                const driverHeaderPrimary =
                  segs.length === 0
                    ? 'No driver activity'
                    : segs.length === 1
                      ? `${segs[0].driverName}${segs[0].driverCode ? ` (${segs[0].driverCode})` : ''}`
                      : `${segs.length} Drivers (Mid-Period Change)`;
                const driverHeaderSecondary =
                  segs.length <= 1
                    ? `${activeRides.length} booking${activeRides.length === 1 ? '' : 's'} recorded`
                    : segs.map((seg) => `${seg.driverName}: ${formatRangeLabel(seg.from, seg.to)}`).join(' · ');

                return (
                  <LedgerPrintHeader
                    title="VEHICLE FINANCIAL LEDGER"
                    start={range.start}
                    end={range.end}
                    showHeader={activePrintConfig ? activePrintConfig.showHeader : true}
                    showInfoStrip={activePrintConfig ? activePrintConfig.showHeader : true}
                    showSummaryStrip={activePrintConfig ? activePrintConfig.showSummaryStrip : true}
                    details={[
                      {
                        label: 'Vehicle',
                        primary: `${records.vehicle.make} ${records.vehicle.model}`,
                        secondary: records.vehicle.year ? `Model Year: ${records.vehicle.year}` : null,
                      },
                      {
                        label: 'Plate & Status',
                        primary: records.vehicle.plate_number,
                        secondary: `Status: ${records.vehicle.status}`,
                      },
                      {
                        label: segs.length > 1 ? 'Drivers in Period' : 'Driver',
                        primary: driverHeaderPrimary,
                        secondary: driverHeaderSecondary,
                      },
                    ]}
                    summary={applied ? applied.summary : s}
                  />
                );
              })()}

            <div className="grid gap-4 grid-cols-2 lg:grid-cols-5 print:hidden">
              {[
                {
                  label: 'Bookings',
                  value: String(s.rides_count),
                  note: `${s.cash_rides} cash · ${s.voucher_rides} voucher`,
                  icon: Car,
                  accent: 'text-navy dark:text-gold',
                  bg: 'bg-navy/10 dark:bg-slate-800',
                },
                {
                  label: 'Total Revenue',
                  value: formatSar(s.total_revenue),
                  note: `Cash ${formatAmount(s.cash_revenue)} · Vouchers ${formatAmount(s.voucher_revenue)}${Number(s.other_revenue ?? 0) > 0 ? ` · Card/Transfer ${formatAmount(s.other_revenue)}` : ''}`,
                  icon: Banknote,
                  accent: 'text-navy dark:text-gold',
                  bg: 'bg-navy/10 dark:bg-slate-800',
                },
                {
                  label: 'Total Expenses',
                  value: formatSar(s.expenses_total),
                  note: 'Vehicle & charged costs',
                  icon: Receipt,
                  accent: 'text-rose-700 dark:text-rose-400',
                  bg: 'bg-rose-50 dark:bg-rose-950/40',
                },
                {
                  label: 'Net Revenue',
                  value: formatSar(s.net_revenue),
                  note: 'Revenue − Expenses',
                  icon: Scale,
                  accent: Number(s.net_revenue) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400',
                  bg: Number(s.net_revenue) >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-rose-50 dark:bg-rose-950/40',
                },
                {
                  label: 'Vouchers Outstanding',
                  value: formatSar(s.vouchers_outstanding),
                  note: Number(s.vouchers_outstanding) > 0 ? 'Pending collection' : 'All vouchers settled',
                  icon: Clock,
                  accent: Number(s.vouchers_outstanding) > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-ink-soft',
                  bg: Number(s.vouchers_outstanding) > 0 ? 'bg-amber-50 dark:bg-amber-950/40' : 'bg-zinc-100 dark:bg-zinc-800',
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <Card key={card.label} className="border-line bg-surface">
                    <CardHeader className="pb-1 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                        {card.label}
                      </CardTitle>
                      <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${card.bg}`}>
                        <Icon className={`h-4 w-4 ${card.accent}`} strokeWidth={1.75} />
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className={`text-xl font-bold tabular-nums ${card.accent === 'text-rose-700 dark:text-rose-400' ? 'text-rose-700 dark:text-rose-400' : 'text-ink'}`}>
                        {card.value}
                      </div>
                      <p className="text-xs text-ink-soft mt-1">{card.note}</p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <DailyBookingsTable
              rides={records.rides}
              expenses={records.expenses}
              context="vehicle"
              start={range.start}
              end={range.end}
              printConfig={activePrintConfig}
              onOpenReceipt={openReceipt}
              onUpdated={() => setReloadTick((k) => k + 1)}
              emptyTitle="No rides or expenses for this vehicle in the selected date range"
            />
              <LedgerPrintFooter showSignatureBlock={Boolean(activePrintConfig?.showSignatureBlock)} />
            </div>
            <LedgerPrintOptionsModal
              open={printOptionsOpen}
              onOpenChange={setPrintOptionsOpen}
              rides={records.rides}
              expenses={records.expenses}
              context="vehicle"
              onConfirmPrint={triggerPrintWithConfig}
            />
          </>
        )
      )}

      <div className="print:hidden">
        <AssignmentHistory key={`vhist-${vehicleId}-${historyTick}`} vehicleId={vehicleId} />
      </div>
      <ReceiptModal path={receiptPath} onClose={() => setReceiptPath(null)} />
      {vehicle && (
        <DeleteEntityModal
          type="vehicle"
          entityId={vehicleId}
          entityName={`${vehicle.make} ${vehicle.model} (${vehicle.plate_number})`}
          confirmMatch={vehicle.plate_number}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onDeleted={() => router.push('/admin/vehicles')}
        />
      )}
    </div>
  );
}
