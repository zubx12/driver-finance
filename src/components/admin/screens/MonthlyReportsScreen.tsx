'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertCircle, Download, Printer, Search, X } from 'lucide-react';
import { ReceiptModal } from '@/components/admin/ReceiptModal';
import { EntryDetailModal, type EntryDetailData } from '@/components/admin/EntryDetailModal';
import { currentMonth } from '@/lib/data/settlements';
import { riyadhToday } from '@/lib/dates';
import {
  driverStatementCsv,
  vehicleReportCsv,
  type DriverStatement,
  type VehicleMonthReport,
} from '@/lib/data/reports';
import { downloadCsv } from '@/lib/csv';
import {
  DEFAULT_VEHICLE_PRINT_SECTIONS,
  VehicleMonthReportView,
  type VehicleReportPrintSections,
} from '@/components/reports/VehicleMonthReportView';
import {
  DEFAULT_DRIVER_PRINT_SECTIONS,
  DriverStatementView,
  type DriverStatementPrintSections,
} from '@/components/reports/DriverStatementView';
import type { ReportSelectOption, ReportsOptionsData } from '@/lib/admin/adminPanelTypes';

type Kind = 'vehicle' | 'driver';

const CACHE_TTL_MS = 30_000;
const reportCache = new Map<
  string,
  { at: number; kind: Kind; data: VehicleMonthReport | DriverStatement }
>();
let cachedOptions: ReportsOptionsData | null = null;

const VEHICLE_SECTION_LABELS: { key: keyof VehicleReportPrintSections; label: string }[] = [
  { key: 'summaryCards', label: 'Color Summary' },
  { key: 'drivers', label: 'Drivers' },
  { key: 'dailySummary', label: 'Daily Totals' },
  { key: 'rides', label: 'All Rides' },
  { key: 'vouchers', label: 'V (Vouchers)' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'adjustments', label: 'Corrections' },
  { key: 'payout', label: 'Driver Pay & Net' },
];

const DRIVER_SECTION_LABELS: { key: keyof DriverStatementPrintSections; label: string }[] = [
  { key: 'summaryCards', label: 'Color Summary' },
  { key: 'settlement', label: 'Settlement' },
  { key: 'cashRides', label: 'Cash Rides' },
  { key: 'vouchersCollected', label: 'V Collected' },
  { key: 'expensesPaid', label: 'Expenses Paid' },
  { key: 'handovers', label: 'Cash Handovers' },
];

type ReportPresetId = 'full' | 'summary' | 'revenue' | 'costs' | 'custom';

export default function AdminReportsPage({
  initialOptions,
}: {
  initialOptions?: ReportsOptionsData;
}) {
  return (
    <Suspense fallback={<div className="text-center text-zinc-400 py-16 text-sm">Loading…</div>}>
      <ReportsPage initialOptions={initialOptions} />
    </Suspense>
  );
}

function ReportsPage({ initialOptions }: { initialOptions?: ReportsOptionsData }) {
  const params = useSearchParams();
  const linkKind: Kind = params.get('kind') === 'driver' ? 'driver' : 'vehicle';
  const linkTarget = params.get(linkKind) ?? '';
  const linkMonth = params.get('month') ?? '';

  const [kind, setKind] = useState<Kind>(linkKind);
  const [periodMode, setPeriodMode] = useState<'month' | 'custom'>('month');
  const [month, setMonth] = useState(
    /^\d{4}-\d{2}$/.test(linkMonth) ? linkMonth : currentMonth()
  );
  const [fromDate, setFromDate] = useState(`${currentMonth()}-01`);
  const [toDate, setToDate] = useState(riyadhToday());
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'Cash' | 'Voucher'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [vehicles, setVehicles] = useState<ReportSelectOption[]>(
    initialOptions?.vehicles ?? cachedOptions?.vehicles ?? []
  );
  const [drivers, setDrivers] = useState<ReportSelectOption[]>(
    initialOptions?.drivers ?? cachedOptions?.drivers ?? []
  );
  const [vehicleId, setVehicleId] = useState(linkKind === 'vehicle' ? linkTarget : '');
  const [driverId, setDriverId] = useState(linkKind === 'driver' ? linkTarget : '');
  const [report, setReport] = useState<VehicleMonthReport | null>(null);
  const [statement, setStatement] = useState<DriverStatement | null>(null);
  const [loading, setLoading] = useState(Boolean(linkTarget));
  const [error, setError] = useState<string | null>(null);
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [inspectedEntry, setInspectedEntry] = useState<EntryDetailData | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [vehicleSections, setVehicleSections] = useState<VehicleReportPrintSections>(
    DEFAULT_VEHICLE_PRINT_SECTIONS
  );
  const [driverSections, setDriverSections] = useState<DriverStatementPrintSections>(
    DEFAULT_DRIVER_PRINT_SECTIONS
  );
  const [reportPreset, setReportPreset] = useState<ReportPresetId>('full');
  const [selectedDrivers, setSelectedDrivers] = useState<string[] | null>(null);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');

  useEffect(() => {
    if (initialOptions) {
      cachedOptions = initialOptions;
      return;
    }
    if (cachedOptions) return;

    const controller = new AbortController();
    Promise.all([
      fetch('/api/admin/vehicles-list', { signal: controller.signal }).then((r) =>
        r.ok ? r.json() : []
      ),
      fetch('/api/admin/drivers-list', { signal: controller.signal }).then((r) =>
        r.ok ? r.json() : []
      ),
    ])
      .then(([vehList, drvList]) => {
        const nextOptions: ReportsOptionsData = {
          vehicles: (vehList as { id: string; plate_number: string; make: string; model: string }[]).map(
            (v) => ({ id: v.id, label: `${v.plate_number} · ${v.make} ${v.model}` })
          ),
          drivers: (drvList as { id: string; name: string }[]).map((d) => ({
            id: d.id,
            label: d.name,
          })),
        };
        cachedOptions = nextOptions;
        setVehicles(nextOptions.vehicles);
        setDrivers(nextOptions.drivers);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [initialOptions]);

  const selectedId = kind === 'vehicle' ? vehicleId : driverId;
  const periodToken =
    periodMode === 'custom'
      ? fromDate && toDate && fromDate <= toDate
        ? `${fromDate}..${toDate}`
        : ''
      : month;

  useEffect(() => {
    if (!selectedId || !periodToken) return;
    const key = `${kind}:${selectedId}:${periodToken}`;
    const controller = new AbortController();
    let active = true;

    async function load() {
      const hit = reportCache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        if (!active) return;
        if (hit.kind === 'vehicle') {
          setReport(hit.data as VehicleMonthReport);
          setStatement(null);
        } else {
          setStatement(hit.data as DriverStatement);
          setReport(null);
        }
        setError(null);
        setLoading(false);
        return;
      }

      const qs =
        periodMode === 'custom'
          ? new URLSearchParams({ kind, id: selectedId, from: fromDate, to: toDate })
          : new URLSearchParams({ kind, id: selectedId, month });
      const res = await fetch(`/api/admin/monthly-report?${qs.toString()}`, {
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'Failed to load monthly report');
      }
      reportCache.set(key, { at: Date.now(), kind, data: body });
      if (!active) return;
      if (kind === 'vehicle') {
        setReport(body as VehicleMonthReport);
        setStatement(null);
      } else {
        setStatement(body as DriverStatement);
        setReport(null);
      }
      setError(null);
      setLoading(false);
    }

    load().catch((err) => {
      if (!active || (err as Error).name === 'AbortError') return;
      setError((err as Error).message);
      setReport(null);
      setStatement(null);
      setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [kind, selectedId, periodMode, month, fromDate, toDate, periodToken, reloadTick]);

  const choose = (k: Kind, id: string) => {
    const key = `${k}:${id}:${periodToken}`;
    if (id && periodToken && !reportCache.has(key)) setLoading(true);
    setSelectedDrivers(null);
    if (k === 'vehicle') setVehicleId(id);
    else setDriverId(id);
  };

  const switchKind = (k: Kind) => {
    if (k === kind) return;
    setReport(null);
    setStatement(null);
    setError(null);
    setSelectedDrivers(null);
    const id = k === 'vehicle' ? vehicleId : driverId;
    setLoading(Boolean(id) && Boolean(periodToken) && !reportCache.has(`${k}:${id}:${periodToken}`));
    setKind(k);
  };

  const changeMonth = (m: string) => {
    if (!m || m === month) return;
    setSelectedDrivers(null);
    setLoading(Boolean(selectedId) && !reportCache.has(`${kind}:${selectedId}:${m}`));
    setMonth(m);
  };

  const driverName = drivers.find((d) => d.id === driverId)?.label ?? 'Driver';
  const shown = kind === 'vehicle' ? report : statement;
  const periodFileSlug =
    periodMode === 'custom' ? `${fromDate}_to_${toDate}` : month;

  const exportCsv = () => {
    if (kind === 'vehicle' && report) {
      downloadCsv(
        `vehicle-report-${report.vehicle.plate_number}-${periodFileSlug}.csv`,
        vehicleReportCsv(report)
      );
    } else if (kind === 'driver' && statement) {
      downloadCsv(
        `driver-statement-${driverName.replace(/\s+/g, '-')}-${periodFileSlug}.csv`,
        driverStatementCsv(statement, driverName)
      );
    }
  };

  const toggleVehicleSection = (key: keyof VehicleReportPrintSections) => {
    setReportPreset('custom');
    setVehicleSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleDriverSection = (key: keyof DriverStatementPrintSections) => {
    setReportPreset('custom');
    setDriverSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const applyPreset = (preset: Exclude<ReportPresetId, 'custom'>) => {
    setReportPreset(preset);
    if (kind === 'vehicle') {
      setVehicleSections((prev) => {
        const shared = {
          splitByDriver: prev.splitByDriver,
          hideEmptySections: prev.hideEmptySections,
          showSignatureBlock: preset === 'summary' ? true : prev.showSignatureBlock,
        };
        if (preset === 'full') return { ...DEFAULT_VEHICLE_PRINT_SECTIONS, ...shared };
        if (preset === 'summary') {
          return {
            ...shared,
            summaryCards: true,
            drivers: true,
            dailySummary: false,
            rides: false,
            vouchers: false,
            expenses: false,
            adjustments: false,
            payout: true,
          };
        }
        if (preset === 'revenue') {
          return {
            ...shared,
            summaryCards: true,
            drivers: false,
            dailySummary: true,
            rides: true,
            vouchers: true,
            expenses: false,
            adjustments: false,
            payout: false,
          };
        }
        return {
          ...shared,
          summaryCards: true,
          drivers: false,
          dailySummary: false,
          rides: false,
          vouchers: false,
          expenses: true,
          adjustments: true,
          payout: true,
        };
      });
    } else {
      setDriverSections((prev) => {
        const shared = {
          hideEmptySections: prev.hideEmptySections,
          showSignatureBlock: preset === 'summary' ? true : prev.showSignatureBlock,
        };
        if (preset === 'full') return { ...DEFAULT_DRIVER_PRINT_SECTIONS, ...shared };
        if (preset === 'summary') {
          return {
            ...shared,
            summaryCards: true,
            settlement: true,
            cashRides: false,
            vouchersCollected: false,
            expensesPaid: false,
            handovers: true,
          };
        }
        if (preset === 'revenue') {
          return {
            ...shared,
            summaryCards: true,
            settlement: false,
            cashRides: true,
            vouchersCollected: true,
            expensesPaid: false,
            handovers: false,
          };
        }
        return {
          ...shared,
          summaryCards: true,
          settlement: true,
          cashRides: false,
          vouchersCollected: false,
          expensesPaid: true,
          handovers: true,
        };
      });
    }
  };

  const resetAllSections = () => applyPreset('full');

  const vehicleDriverOptions = (() => {
    if (kind !== 'vehicle' || !report) return [];
    const set = new Set<string>();
    for (const d of report.drivers) set.add(d.driver);
    for (const x of report.rides ?? []) if (x.driver) set.add(x.driver);
    for (const e of report.expenses) if (e.driver) set.add(e.driver);
    return Array.from(set);
  })();

  const toggleDriverFilter = (name: string) => {
    const current = new Set(selectedDrivers ?? vehicleDriverOptions);
    if (current.has(name)) {
      if (current.size <= 1) return;
      current.delete(name);
    } else {
      current.add(name);
    }
    const next = Array.from(current);
    setSelectedDrivers(next.length === vehicleDriverOptions.length ? null : next);
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="space-y-4 print:hidden">
        <header>
          <h1 className="text-3xl font-bold tracking-tight">Monthly Reports</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            Everything for one vehicle or driver in a month. Choose which details to view, print, or save as PDF.
          </p>
        </header>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-surface dark:bg-zinc-900 p-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-zinc-500">Report</span>
              <div className="flex rounded-lg border border-zinc-300 dark:border-zinc-700 overflow-hidden h-9">
                {(['vehicle', 'driver'] as Kind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => switchKind(k)}
                    className={`px-3 text-sm font-medium cursor-pointer ${
                      kind === k ? 'bg-navy text-white' : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {k === 'vehicle' ? 'Vehicle report' : 'Driver statement'}
                  </button>
                ))}
              </div>
            </div>
            <label className="text-xs font-semibold text-zinc-500 flex flex-col gap-1">
              <span>{kind === 'vehicle' ? 'Vehicle' : 'Driver'}</span>
              <select
                value={selectedId}
                onChange={(e) => choose(kind, e.target.value)}
                className="h-9 w-64 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-sm font-normal text-zinc-900 dark:text-zinc-100"
              >
                <option value="">Choose…</option>
                {(kind === 'vehicle' ? vehicles : drivers).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-zinc-500">Period</span>
              <div className="flex rounded-lg border border-zinc-300 dark:border-zinc-700 overflow-hidden h-9">
                {(
                  [
                    ['month', 'Month'],
                    ['custom', 'Custom Dates'],
                  ] as const
                ).map(([pm, label]) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => {
                      if (pm === periodMode) return;
                      if (pm === 'custom') {
                        const baseMonth = month || currentMonth();
                        const today = riyadhToday();
                        const isCurMonth = baseMonth === currentMonth();
                        const [yr, mo] = baseMonth.split('-').map(Number);
                        const lastDay = new Date(Date.UTC(yr, mo, 0)).toISOString().slice(0, 10);
                        setFromDate(`${baseMonth}-01`);
                        setToDate(isCurMonth ? today : lastDay);
                      }
                      setPeriodMode(pm);
                    }}
                    className={`px-3 text-xs font-semibold cursor-pointer ${
                      periodMode === pm ? 'bg-navy text-white' : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {periodMode === 'month' ? (
              <label className="text-xs font-semibold text-zinc-500 flex flex-col gap-1">
                <span>Month</span>
                <Input
                  type="month"
                  max={currentMonth()}
                  value={month}
                  onChange={(e) => changeMonth(e.target.value)}
                  className="h-9 w-44"
                />
              </label>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs font-semibold text-zinc-500 flex flex-col gap-1">
                  <span>From</span>
                  <Input
                    type="date"
                    max={toDate || riyadhToday()}
                    value={fromDate}
                    onChange={(e) => {
                      const nextFrom = e.target.value;
                      setFromDate(nextFrom);
                      if (nextFrom && toDate && nextFrom > toDate) setToDate(nextFrom);
                    }}
                    className="h-9 w-38"
                  />
                </label>
                <label className="text-xs font-semibold text-zinc-500 flex flex-col gap-1">
                  <span>To</span>
                  <Input
                    type="date"
                    min={fromDate}
                    max={riyadhToday()}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="h-9 w-38"
                  />
                </label>
              </div>
            )}
            <div className="flex gap-2 ml-auto">
              <Button variant="outline" disabled={!shown} onClick={exportCsv} className="h-9 gap-2">
                <Download className="h-4 w-4" />
                CSV
              </Button>
              <Button
                disabled={!shown}
                onClick={() => window.print()}
                className="h-9 gap-2 bg-navy hover:bg-navy-deep text-white"
              >
                <Printer className="h-4 w-4" />
                Print / PDF
              </Button>
            </div>
          </div>

          {/* Custom Filters (Payment Type, Keyword Search & Driver) */}
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mr-0.5">
              Custom Filter:
            </span>
            <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden h-8 text-xs">
              {(
                [
                  ['all', 'All Payments'],
                  ['Cash', 'Cash'],
                  ['Voucher', 'V (Vouchers)'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPaymentFilter(val)}
                  className={`px-2.5 font-semibold cursor-pointer ${
                    paymentFilter === val
                      ? 'bg-navy text-white'
                      : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search route, payer, ref, expense…"
                className="h-8 pl-8 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {(paymentFilter !== 'all' || searchQuery.trim() || selectedDrivers) && (
              <button
                type="button"
                onClick={() => {
                  setPaymentFilter('all');
                  setSearchQuery('');
                  setSelectedDrivers(null);
                }}
                className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
            {/* 1-Click Print Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mr-1">
                  Quick Print:
                </span>
                {(
                  [
                    ['full', 'Full Report'],
                    ['summary', 'Summary Only (1-Page)'],
                    ['revenue', 'Rides & V'],
                    ['costs', 'Expenses & Pay'],
                    ['custom', 'Custom'],
                  ] as const
                ).map(([pid, label]) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() =>
                      pid === 'custom' ? setReportPreset('custom') : applyPreset(pid)
                    }
                    className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      reportPreset === pid
                        ? 'bg-navy text-white border-navy'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={resetAllSections}
                className="text-xs font-semibold text-navy dark:text-gold hover:underline cursor-pointer"
              >
                Select all
              </button>
            </div>

            {/* Section Checkpoints */}
            <div className="flex flex-wrap gap-2">
              {kind === 'vehicle'
                ? VEHICLE_SECTION_LABELS.map((item) => {
                    const checked = vehicleSections[item.key];
                    return (
                      <label
                        key={item.key}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none ${
                          checked
                            ? 'border-navy/40 bg-navy/5 text-navy dark:border-gold/40 dark:bg-gold/10 dark:text-gold'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleVehicleSection(item.key)}
                          className="h-3.5 w-3.5 accent-navy rounded"
                        />
                        {item.label}
                      </label>
                    );
                  })
                : DRIVER_SECTION_LABELS.map((item) => {
                    const checked = driverSections[item.key];
                    return (
                      <label
                        key={item.key}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none ${
                          checked
                            ? 'border-navy/40 bg-navy/5 text-navy dark:border-gold/40 dark:bg-gold/10 dark:text-gold'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDriverSection(item.key)}
                          className="h-3.5 w-3.5 accent-navy rounded"
                        />
                        {item.label}
                      </label>
                    );
                  })}
            </div>

            {/* Layout, Signatures & Per-Driver Split Checkpoints */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={
                      kind === 'vehicle'
                        ? vehicleSections.hideEmptySections
                        : driverSections.hideEmptySections
                    }
                    onChange={() =>
                      kind === 'vehicle'
                        ? toggleVehicleSection('hideEmptySections')
                        : toggleDriverSection('hideEmptySections')
                    }
                    className="h-3.5 w-3.5 accent-navy"
                  />
                  Hide empty sections
                </label>

                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={
                      kind === 'vehicle'
                        ? vehicleSections.showSignatureBlock
                        : driverSections.showSignatureBlock
                    }
                    onChange={() =>
                      kind === 'vehicle'
                        ? toggleVehicleSection('showSignatureBlock')
                        : toggleDriverSection('showSignatureBlock')
                    }
                    className="h-3.5 w-3.5 accent-navy"
                  />
                  Signature lines
                </label>

                {kind === 'vehicle' && vehicleDriverOptions.length > 1 && (
                  <>
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-navy/30 bg-navy/5 text-navy dark:text-gold cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={vehicleSections.splitByDriver}
                        onChange={() => toggleVehicleSection('splitByDriver')}
                        className="h-3.5 w-3.5 accent-navy"
                      />
                      Separate table per driver
                    </label>

                    {vehicleDriverOptions.map((dName) => {
                      const active = !selectedDrivers || selectedDrivers.includes(dName);
                      return (
                        <label
                          key={dName}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${
                            active
                              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 font-semibold'
                              : 'border-zinc-200 text-zinc-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleDriverFilter(dName)}
                            className="h-3.5 w-3.5 accent-navy"
                          />
                          {dName}
                        </label>
                      );
                    })}
                  </>
                )}
              </div>

              <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-700 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    orientation === 'portrait' ? 'bg-navy text-white' : 'text-zinc-500'
                  }`}
                >
                  Portrait
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    orientation === 'landscape' ? 'bg-navy text-white' : 'text-zinc-500'
                  }`}
                >
                  Landscape
                </button>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-red-700 dark:text-red-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
      </div>

      <style media="print">{`@page { size: A4 ${orientation}; margin: 10mm; }`}</style>

      {!selectedId ? (
        <div className="text-center text-zinc-400 py-16 text-sm print:hidden">
          Choose a {kind === 'vehicle' ? 'vehicle' : 'driver'} and a month.
        </div>
      ) : loading ? (
        <div className="text-center text-zinc-400 py-16 text-sm print:hidden">Loading report…</div>
      ) : kind === 'vehicle' && report ? (
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 print:border-0 print:p-0 print:bg-white">
          <VehicleMonthReportView
            r={report}
            sections={vehicleSections}
            selectedDrivers={selectedDrivers}
            paymentFilter={paymentFilter}
            searchQuery={searchQuery}
            onReceipt={setReceiptPath}
            onInspectEntry={setInspectedEntry}
          />
        </div>
      ) : kind === 'driver' && statement ? (
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 print:border-0 print:p-0 print:bg-white">
          <DriverStatementView
            st={statement}
            driverName={driverName}
            who="office"
            sections={driverSections}
            paymentFilter={paymentFilter}
            searchQuery={searchQuery}
            onReceipt={setReceiptPath}
            onInspectEntry={setInspectedEntry}
          />
        </div>
      ) : null}

      <EntryDetailModal
        entry={inspectedEntry}
        onClose={() => setInspectedEntry(null)}
        onSaved={() => {
          reportCache.clear();
          setLoading(true);
          setReloadTick((k) => k + 1);
        }}
        onOpenReceipt={(path) => {
          setInspectedEntry(null);
          setReceiptPath(path);
        }}
      />
      <ReceiptModal path={receiptPath} onClose={() => setReceiptPath(null)} />
    </div>
  );
}
