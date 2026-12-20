'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Building,
  ChevronDown,
  ChevronLeft,
  FileText,
} from 'lucide-react';
import { DriverClearance } from '@/components/admin/DriverClearance';
import { DriverProfileCard } from '@/components/admin/DriverProfileCard';
import { DriverOverview } from '@/components/admin/DriverOverview';
import { DateRangePicker } from '@/components/admin/DateRangePicker';
import { LedgerPrintFooter, LedgerPrintHeader } from '@/components/admin/LedgerPrintHeader';
import { LedgerPrintOptionsModal } from '@/components/admin/LedgerPrintOptionsModal';
import { VoucherPrintSheet } from '@/components/admin/VoucherPrintSheet';
import { AdminAddExpenseModal } from '@/components/admin/AdminAddExpenseModal';
import { LedgerActionsMenu } from '@/components/admin/LedgerActionsMenu';
import { ReceiptModal } from '@/components/admin/ReceiptModal';
import { DriverCashVouchers } from '@/components/admin/DriverCashVouchers';
import { DriverPayModal } from '@/components/admin/DriverPayModal';
import { DriverRecordHandoverModal } from '@/components/admin/DriverRecordHandoverModal';
import { DriverSettlementsPay } from '@/components/admin/DriverSettlementsPay';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { riyadhToday, monthOf, type DateRange } from '@/lib/dates';
import { applyLedgerPrintConfig, type LedgerPrintConfig } from '@/lib/data/dailyLedger';
import {
  driverRangeCsv,
  fetchDriverLiveBalance,
  fetchDriverRangeRecords,
  invalidateRangeReportsCache,
  seedDriverLiveBalanceCache,
  seedDriverRangeCache,
  vouchersRangeCsv,
  type DriverLiveBalance,
  type DriverRangeRecords,
} from '@/lib/data/rangeReports';
import { downloadCsv } from '@/lib/csv';
import { formatAmount, formatSar } from '@/lib/format';

const WORKSPACE_TABS = ['overview', 'cash', 'profile'] as const;
type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

function normalizeTabParam(raw: string | null): WorkspaceTab {
  if (raw === 'rides' || raw === 'expenses') return 'overview';
  if (raw === 'settlements' || raw === 'pay' || raw === 'reports') return 'cash';
  if (raw === 'history') return 'profile';
  return (WORKSPACE_TABS as readonly string[]).includes(raw ?? '')
    ? (raw as WorkspaceTab)
    : 'overview';
}

interface Driver {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
  phone: string | null;
  iqama_number: string | null;
  iqama_expiry: string | null;
  agreement_notes: string | null;
  agreement_version: number | null;
  agreement_accepted_at: string | null;
  agreement_accepted_version: number | null;
  status: string;
  vehicle_id: string | null;
  created_at: string | null;
  last_activity: string | null;
}

interface Vehicle {
  id: string;
  make: string;
  model: string;
  plate_number: string;
  year: number | null;
}

interface PayTerms {
  compensation_type: 'commission' | 'fixed_salary';
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
  bonus_rate: number | null;
  effective_from: string;
  effective_to: string | null;
}

interface DriverProfileData {
  driver: Driver;
  vehicle: (Vehicle & { since: string | null }) | null;
  driverCompensation: PayTerms | null;
  balance: { carried_forward: number; period_start: string } | null;
}

async function fetchDriverProfile(id: string, month: string): Promise<DriverProfileData> {
  const qs = new URLSearchParams({ action: 'profile', driverId: id, month });
  const res = await fetch(`/api/admin/driver-detail?${qs.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body?.message ?? 'The driver could not be loaded.');
  return body as DriverProfileData;
}

interface MonthOption {
  label: string;
  value: string;
  start: string;
  end: string;
}

function getMonthOptions(count: number): MonthOption[] {
  const options: MonthOption[] = [];
  const [y, m] = riyadhToday().split('-').map(Number);
  for (let i = 0; i < count; i++) {
    const year = y + Math.floor((m - 1 - i) / 12);
    const month = (((m - 1 - i) % 12) + 12) % 12 + 1;
    const value = `${year}-${String(month).padStart(2, '0')}`;
    const { start, end } = monthOf(`${value}-01`);
    options.push({
      label: new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
      value,
      start,
      end,
    });
  }
  return options;
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'DR';
}

export interface DriverDetailBootstrapProps {
  driverId: string;
  initialMonth?: string;
  initialStart?: string;
  initialEnd?: string;
  initialTab?: string;
  initialProfile?: DriverProfileData;
  initialLiveBalance?: DriverLiveBalance | null;
  initialRangeRecords?: DriverRangeRecords | null;
}

export function DriverDetailClient({
  driverId: id,
  initialMonth,
  initialStart,
  initialEnd,
  initialTab,
  initialProfile,
  initialLiveBalance,
  initialRangeRecords,
}: DriverDetailBootstrapProps) {
  const monthOptions = getMonthOptions(12);
  const today = riyadhToday();

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const m =
      initialMonth ??
      (typeof window === 'undefined'
        ? null
        : new URLSearchParams(window.location.search).get('month'));
    return monthOptions.find((o) => o.value === m) ?? monthOptions[0];
  });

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
      if (
        from &&
        to &&
        /^\d{4}-\d{2}-\d{2}$/.test(from) &&
        /^\d{4}-\d{2}-\d{2}$/.test(to) &&
        from <= to
      ) {
        return { start: from, end: to > today ? today : to };
      }
      const m = sp.get('month');
      const found = monthOptions.find((o) => o.value === m);
      if (found) {
        return { start: found.start, end: found.end > today ? today : found.end };
      }
    }
    return { start: monthOptions[0].start, end: today };
  });

  const [tab, setTab] = useState<WorkspaceTab>(() => {
    const t =
      initialTab ??
      (typeof window === 'undefined'
        ? null
        : new URLSearchParams(window.location.search).get('tab'));
    return normalizeTabParam(t);
  });

  const syncAddress = (t: WorkspaceTab, m: string, r: DateRange) =>
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}?tab=${t}&month=${m}&from=${r.start}&to=${r.end}`
    );

  const changeTab = (t: WorkspaceTab) => {
    setTab(t);
    syncAddress(t, selectedMonth.value, range);
  };

  const changeRange = (next: DateRange) => {
    setRange(next);
    syncAddress(tab, selectedMonth.value, next);
  };

  const [driver, setDriver] = useState<Driver | null>(initialProfile?.driver ?? null);
  const [vehicle, setVehicle] = useState<DriverProfileData['vehicle']>(
    initialProfile?.vehicle ?? null
  );
  const [balance, setBalance] = useState<DriverProfileData['balance']>(
    initialProfile?.balance ?? null
  );
  const [liveBalance, setLiveBalance] = useState<DriverLiveBalance | null>(
    initialLiveBalance ?? null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [driverCompensation, setDriverCompensation] = useState<PayTerms | null>(
    initialProfile?.driverCompensation ?? null
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialProfile);
  const [printMode, setPrintMode] = useState<'ledger' | 'vouchers'>('ledger');
  const [printOptionsOpen, setPrintOptionsOpen] = useState(false);
  const [activePrintConfig, setActivePrintConfig] = useState<LedgerPrintConfig | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [financeRefreshKey, setFinanceRefreshKey] = useState(0);
  const seededRangeKeyRef = useRef<string | null>(
    initialRangeRecords ? `${id}:${range.start}:${range.end}:0` : null
  );

  const rangeKey = `${id}:${range.start}:${range.end}:${reloadTick}`;
  const [rangeState, setRangeState] = useState<{
    key: string;
    records: DriverRangeRecords | null;
    error: string | null;
  }>(() =>
    initialRangeRecords
      ? { key: `${id}:${range.start}:${range.end}:0`, records: initialRangeRecords, error: null }
      : { key: '', records: null, error: null }
  );
  const rangeRecords = rangeState.records;
  const rangeError = rangeState.error;
  const rangeLoading = rangeState.key !== rangeKey;

  useEffect(() => {
    if (initialLiveBalance) seedDriverLiveBalanceCache(id, initialLiveBalance);
    if (initialRangeRecords) {
      seedDriverRangeCache(id, range.start, range.end, initialRangeRecords);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id || initialProfile) return;
    let active = true;
    async function loadInitial() {
      try {
        const qs = new URLSearchParams({
          action: 'bootstrap',
          driverId: id,
          month: selectedMonth.value,
          start: range.start,
          end: range.end,
        });
        const res = await fetch(`/api/admin/driver-detail?${qs.toString()}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body?.message ?? 'The driver could not be loaded.');
        if (!active) return;

        const data = body.profile as DriverProfileData;
        const live = (body.liveBalance as DriverLiveBalance | null) ?? null;
        const initialRange = body.rangeRecords as DriverRangeRecords;

        if (live) seedDriverLiveBalanceCache(id, live);
        if (initialRange) {
          seedDriverRangeCache(id, range.start, range.end, initialRange);
          seededRangeKeyRef.current = `${id}:${range.start}:${range.end}:0`;
          setRangeState({ key: `${id}:${range.start}:${range.end}:0`, records: initialRange, error: null });
        }
        setDriver(data.driver);
        setVehicle(data.vehicle);
        setBalance(data.balance);
        setLiveBalance(live);
        setDriverCompensation(data.driverCompensation ?? null);
      } catch (e) {
        if (active) {
          setLoadError(e instanceof Error ? e.message : 'The driver could not be loaded.');
        }
      }
      if (active) setLoading(false);
    }
    void loadInitial();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const loadMonthData = async (month: MonthOption) => {
    try {
      const data = await fetchDriverProfile(id, month.value);
      setDriverCompensation(data.driverCompensation ?? null);
      setActionError(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'The month could not be loaded.');
    }
  };

  const selectMonthValue = (value: string) => {
    const m = monthOptions.find((o) => o.value === value);
    if (m) {
      setSelectedMonth(m);
      syncAddress(tab, m.value, range);
      void loadMonthData(m);
    }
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
    if (!id) return;
    const key = `${id}:${range.start}:${range.end}:${reloadTick}`;
    if (seededRangeKeyRef.current === key) {
      seededRangeKeyRef.current = null;
      return;
    }
    let active = true;
    fetchDriverRangeRecords(id, range.start, range.end, reloadTick > 0)
      .then((res) => {
        if (!active) return;
        setRangeState({ key, records: res, error: null });
      })
      .catch((e) => {
        if (!active) return;
        setRangeState({
          key,
          records: null,
          error: e instanceof Error ? e.message : 'The records could not be loaded.',
        });
      });
    return () => {
      active = false;
    };
  }, [id, range.start, range.end, reloadTick]);

  const refreshFinance = () => {
    invalidateRangeReportsCache();
    setFinanceRefreshKey((k) => k + 1);
    fetchDriverLiveBalance(id, true).then(setLiveBalance).catch(() => {});
  };

  const handleExpenseCreated = () => {
    setReloadTick((t) => t + 1);
    refreshFinance();
  };

  const exportRangeCsv = () => {
    if (!driver || !rangeRecords) return;
    downloadCsv(
      `driver-ledger-${driver.driver_code}-${range.start}-to-${range.end}.csv`,
      driverRangeCsv(`${driver.name} (${driver.driver_code})`, range, rangeRecords)
    );
  };

  const exportVouchersCsv = () => {
    if (!driver || !rangeRecords) return;
    downloadCsv(
      `driver-vouchers-${driver.driver_code}-${range.start}-to-${range.end}.csv`,
      vouchersRangeCsv(`Driver Vouchers — ${driver.name} (${driver.driver_code})`, range, rangeRecords.rides)
    );
  };

  const outstandingRides = (rangeRecords?.rides ?? []).filter(
    (r) => r.payment_method === 'Voucher' && r.payment_status === 'Outstanding'
  );
  const outstandingTotal = outstandingRides.reduce((s, r) => s + Number(r.amount), 0);

  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const openReceipt = (path: string) => {
    setActionError(null);
    setReceiptPath(path);
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto p-4 space-y-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 bg-zinc-100 dark:bg-zinc-800 rounded-2xl animate-pulse" />
        ))}
      </div>
    );
  }

  if (!driver) {
    return (
      <div className="max-w-7xl mx-auto p-8 text-center">
        <p className="text-zinc-500">{loadError ?? 'Driver not found.'}</p>
        <Link href="/admin/drivers">
          <Button variant="outline" className="mt-4">
            Back to Drivers
          </Button>
        </Link>
      </div>
    );
  }

  const subtitleParts: string[] = [driver.driver_code];
  if (driver.username) subtitleParts.push(`@${driver.username}`);
  if (vehicle) subtitleParts.push(`${vehicle.make} ${vehicle.model} (${vehicle.plate_number})`);
  if (vehicle && driverCompensation) {
    subtitleParts.push(
      driverCompensation.compensation_type === 'commission'
        ? `${driverCompensation.commission_percentage}% Commission`
        : `${formatSar(driverCompensation.fixed_salary_amount)} Salary`
    );
  }

  const monthSelectControl = (
    <div className="relative">
      <select
        aria-label="Select statement month"
        value={selectedMonth.value}
        onChange={(e) => selectMonthValue(e.target.value)}
        className="appearance-none h-9 pl-3.5 pr-9 rounded-lg border border-line bg-surface text-xs font-semibold text-ink cursor-pointer focus:outline-none focus:ring-2 focus:ring-navy/20"
      >
        {monthOptions.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-soft pointer-events-none" />
    </div>
  );

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Minimalist 2-line Header */}
      <header className="flex items-center gap-3.5 print:hidden">
        <Link href="/admin/drivers" className="print:hidden">
          <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl border-line">
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="h-11 w-11 rounded-xl bg-navy text-white font-bold text-sm flex items-center justify-center shrink-0">
          {getInitials(driver.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink truncate">{driver.name}</h1>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                driver.status === 'Active'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                  : driver.status === 'Leaving'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
              }`}
            >
              {driver.status}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink-soft mt-0.5 truncate">
            {subtitleParts.join(' · ')}
          </p>
        </div>
      </header>

      {(driver.status === 'Leaving' || driver.status === 'Left') && (
        <DriverClearance driverId={id} onChanged={() => window.location.reload()} />
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-2 text-sm text-red-700 dark:text-red-400"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          {actionError}
        </div>
      )}

      {/* 3 Focused Workspace Tabs */}
      <nav aria-label="Driver" className="flex gap-1 overflow-x-auto border-b border-line print:hidden">
        {(
          [
            ['overview', 'Overview'],
            ['cash', 'Cash & Settlements'],
            ['profile', 'Profile'],
          ] as [WorkspaceTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => changeTab(key)}
            aria-current={tab === key ? 'page' : undefined}
            className={`whitespace-nowrap px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px ${
              tab === key
                ? 'border-navy text-navy dark:text-gold'
                : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="space-y-5">
          {rangeRecords && printMode === 'vouchers' && (
            <VoucherPrintSheet
              title="DRIVER VOUCHER STATEMENT"
              start={range.start}
              end={range.end}
              details={[
                {
                  label: 'Driver',
                  primary: `${driver.name} (${driver.driver_code})`,
                  secondary: driver.phone || (driver.username ? `@${driver.username}` : null),
                },
                {
                  label: 'Assigned Vehicle',
                  primary: vehicle ? `${vehicle.make} ${vehicle.model}` : 'Not assigned',
                  secondary: vehicle ? `Plate: ${vehicle.plate_number}` : null,
                },
                {
                  label: 'Account Status',
                  primary: driver.status,
                  secondary: `Period vouchers only`,
                },
              ]}
              rides={rangeRecords.rides}
            />
          )}

          {activePrintConfig?.orientation === 'landscape' && (
            <style media="print">{`@page { size: A4 landscape; margin: 10mm; }`}</style>
          )}
          {activePrintConfig?.orientation === 'portrait' && (
            <style media="print">{`@page { size: A4 portrait; margin: 10mm; }`}</style>
          )}

          {rangeRecords && printMode === 'ledger' && (
            <LedgerPrintHeader
              title="DRIVER FINANCIAL LEDGER"
              start={range.start}
              end={range.end}
              showHeader={activePrintConfig ? activePrintConfig.showHeader : true}
              showInfoStrip={activePrintConfig ? activePrintConfig.showHeader : true}
              showSummaryStrip={activePrintConfig ? activePrintConfig.showSummaryStrip : true}
              details={[
                {
                  label: 'Driver',
                  primary: `${driver.name} (${driver.driver_code})`,
                  secondary: [
                    driver.username ? `@${driver.username}` : null,
                    driver.phone ? driver.phone : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || `Status: ${driver.status}`,
                },
                {
                  label: 'Assigned Vehicle',
                  primary: vehicle
                    ? `${vehicle.make} ${vehicle.model}${vehicle.year ? ` (${vehicle.year})` : ''}`
                    : 'Not assigned',
                  secondary: vehicle ? `Plate: ${vehicle.plate_number}` : null,
                },
                {
                  label: 'Pay Terms',
                  primary:
                    vehicle && driverCompensation
                      ? driverCompensation.compensation_type === 'commission'
                        ? `${driverCompensation.commission_percentage}% Commission`
                        : `${formatSar(driverCompensation.fixed_salary_amount)} Salary`
                      : 'Not configured',
                  secondary:
                    vehicle && driverCompensation && Number(driverCompensation.bonus_rate) > 0
                      ? `+${driverCompensation.bonus_rate}% Bonus`
                      : `Status: ${driver.status}`,
                },
                {
                  label: 'All-Time Balance',
                  primary: liveBalance
                    ? Number(liveBalance.running_balance) > 0
                      ? `Driver owes ${formatSar(liveBalance.running_balance)}`
                      : Number(liveBalance.running_balance) < 0
                        ? `Company owes ${formatSar(-Number(liveBalance.running_balance))}`
                        : 'SAR 0 (Settled)'
                    : '—',
                  secondary: liveBalance
                    ? `Cash ${formatAmount(liveBalance.cash_collected)} − Pay ${formatAmount(liveBalance.total_driver_pay ?? liveBalance.driver_pay)}`
                    : null,
                },
              ]}
              summary={
                activePrintConfig
                  ? applyLedgerPrintConfig(rangeRecords.rides, rangeRecords.expenses, activePrintConfig)
                      .summary
                  : rangeRecords.summary
              }
            />
          )}

          <DateRangePicker
            range={range}
            onChange={changeRange}
            actions={
              <>
                <LedgerActionsMenu
                  disabled={!rangeRecords || rangeLoading}
                  hasVouchers={Boolean(
                    rangeRecords?.rides.some((r) => r.payment_method === 'Voucher')
                  )}
                  onExportCsv={exportRangeCsv}
                  onOpenPrintOptions={() => setPrintOptionsOpen(true)}
                  onPrintLedger={() => triggerPrintWithConfig(null)}
                  onPrintVouchers={triggerPrintVouchers}
                  onExportVouchersCsv={exportVouchersCsv}
                />
                <AdminAddExpenseModal
                  defaultDriverId={id}
                  defaultVehicleId={vehicle?.id}
                  onCreated={handleExpenseCreated}
                />
              </>
            }
          />

          <div className={printMode === 'vouchers' ? 'print:hidden space-y-5' : 'space-y-5'}>
            <DriverOverview
              range={range}
              records={rangeRecords}
              loading={rangeLoading}
              error={rangeError}
              printConfig={activePrintConfig}
              onOpenReceipt={openReceipt}
              onUpdated={refreshFinance}
            />

          {outstandingRides.length > 0 && (
            <Card className="border-amber-200 dark:border-amber-800 bg-amber-50/30 dark:bg-amber-950/10 print:hidden">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <FileText className="h-4 w-4 text-amber-600" />
                  Outstanding Vouchers ({outstandingRides.length} unpaid — {formatSar(outstandingTotal)})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                {(() => {
                  const groups: Record<
                    string,
                    { name: string; rides: typeof outstandingRides; total: number }
                  > = {};
                  for (const r of outstandingRides) {
                    const name = r.payer_name || 'Unknown Payer';
                    if (!groups[name]) groups[name] = { name, rides: [], total: 0 };
                    groups[name].rides.push(r);
                    groups[name].total += Number(r.amount);
                  }
                  return Object.values(groups).map((group) => (
                    <div key={group.name} className="mb-4 last:mb-0">
                      <div className="flex items-center gap-2 mb-2">
                        <Building className="h-4 w-4 text-navy dark:text-gold" />
                        <span className="font-semibold text-sm">{group.name}</span>
                        <span className="ml-auto font-bold text-amber-600 tabular-nums">
                          {formatSar(group.total)}
                        </span>
                      </div>
                      <div className="space-y-1 pl-6">
                        {group.rides.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between text-xs py-1.5 px-3 bg-surface rounded-md border border-line/60"
                          >
                            <span className="text-ink-soft">
                              {new Date(r.ride_date + 'T00:00:00').toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                              })}
                              {r.route ? ` · ${r.route}` : ''}
                              {r.reference ? ` · Ref: ${r.reference}` : ''}
                            </span>
                            <span className="font-semibold text-amber-600 tabular-nums">
                              {formatSar(r.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ));
                })()}
              </CardContent>
            </Card>
          )}

            <LedgerPrintFooter showSignatureBlock={Boolean(activePrintConfig?.showSignatureBlock)} />
          </div>
          {rangeRecords && (
            <LedgerPrintOptionsModal
              open={printOptionsOpen}
              onOpenChange={setPrintOptionsOpen}
              rides={rangeRecords.rides}
              expenses={rangeRecords.expenses}
              context="driver"
              onConfirmPrint={triggerPrintWithConfig}
            />
          )}
        </div>
      )}

      {tab === 'cash' && (
        <div className="space-y-4">
          {liveBalance && (
            <Card className="border-line bg-surface gap-0 py-0 overflow-hidden">
              <CardContent className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                        Live Balance · Till Today
                      </span>
                      <span className="text-[11px] text-ink-soft">
                        {liveBalance.unclosed_from
                          ? `Since ${new Date(`${liveBalance.unclosed_from}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`
                          : 'All activity'}
                        {Number(liveBalance.opening_balance) !== 0
                          ? ` · Carried ${formatSar(liveBalance.opening_balance)}`
                          : ''}
                      </span>
                    </div>
                    <p
                      className={`text-2xl font-bold tabular-nums mt-0.5 ${
                        Number(liveBalance.running_balance) > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : Number(liveBalance.running_balance) < 0
                            ? 'text-navy dark:text-gold'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {Number(liveBalance.running_balance) > 0
                        ? `Driver owes company ${formatSar(liveBalance.running_balance)}`
                        : Number(liveBalance.running_balance) < 0
                          ? `Company owes driver ${formatSar(-Number(liveBalance.running_balance))}`
                          : 'SAR 0 — All settled'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <DriverPayModal
                      driverId={id}
                      driverName={driver.name}
                      primary={Number(liveBalance.running_balance) < 0}
                      suggestedAmount={
                        Number(liveBalance.running_balance) < 0
                          ? -Number(liveBalance.running_balance)
                          : undefined
                      }
                      periodMonth={selectedMonth.value}
                      onPaid={refreshFinance}
                    />
                    <DriverRecordHandoverModal
                      driverId={id}
                      driverName={driver.name}
                      variant={Number(liveBalance.running_balance) < 0 ? 'outline' : 'default'}
                      suggestedAmount={
                        Number(liveBalance.running_balance) > 0
                          ? Number(liveBalance.running_balance)
                          : undefined
                      }
                      onRecorded={refreshFinance}
                    />
                  </div>
                </div>

                {/* Exact formula breakdown tiles */}
                <div
                  className={`grid grid-cols-2 ${
                    Number(liveBalance.payouts_paid ?? 0) > 0
                      ? 'sm:grid-cols-5'
                      : 'sm:grid-cols-4'
                  } gap-2.5 pt-3 border-t border-line text-xs`}
                >
                  <div className="rounded-xl bg-canvas px-3 py-2">
                    <p className="text-ink-soft">Cash + Driver Vouchers</p>
                    <p className="font-bold text-sm tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                      +{formatSar(Number(liveBalance.cash_collected) + Number(liveBalance.vouchers_collected))}
                    </p>
                    {Number(liveBalance.office_voucher_revenue ?? 0) > 0 && (
                      <p className="text-[11px] text-ink-soft mt-0.5">
                        Excludes {formatSar(liveBalance.office_voucher_revenue)} office/open voucher
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-canvas px-3 py-2">
                    <p className="text-ink-soft">Driver Expenses</p>
                    <p className="font-bold text-sm tabular-nums text-rose-700 dark:text-rose-400 mt-0.5">
                      −{formatSar(liveBalance.expenses_paid)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-canvas px-3 py-2">
                    <p className="text-ink-soft">
                      Earned Pay{Number(liveBalance.estimated_pay ?? 0) > 0 ? ' (live)' : ''}
                    </p>
                    <p className="font-bold text-sm tabular-nums text-navy dark:text-gold mt-0.5">
                      −{formatSar(liveBalance.total_driver_pay ?? liveBalance.driver_pay)}
                    </p>
                    {Number(liveBalance.total_net_revenue ?? 0) > 0 && (
                      <p className="text-[11px] text-ink-soft mt-0.5">
                        On {formatSar(liveBalance.total_net_revenue)} net revenue
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-canvas px-3 py-2">
                    <p className="text-ink-soft">Handed Over</p>
                    <p className="font-bold text-sm tabular-nums text-ink mt-0.5">
                      −{formatSar(liveBalance.handovers_confirmed)}
                    </p>
                    {Number(liveBalance.handovers_submitted) > 0 && (
                      <p className="text-[11px] font-medium text-warning mt-0.5">
                        {formatSar(liveBalance.handovers_submitted)} waiting
                      </p>
                    )}
                  </div>
                  {Number(liveBalance.payouts_paid ?? 0) > 0 && (
                    <div className="rounded-xl bg-canvas px-3 py-2">
                      <p className="text-ink-soft">Paid to Driver</p>
                      <p className="font-bold text-sm tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                        +{formatSar(liveBalance.payouts_paid)}
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
          <DriverCashVouchers
            driverId={id}
            month={selectedMonth.value}
            refreshKey={financeRefreshKey}
            liveEstimatedPay={
              selectedMonth.value === riyadhToday().slice(0, 7)
                ? Number(
                    liveBalance?.current_month_estimated_pay ??
                      liveBalance?.estimated_pay ??
                      0
                  )
                : 0
            }
            monthSelector={monthSelectControl}
            onSettled={refreshFinance}
          />
          <DriverSettlementsPay key={`settlements-${id}-${financeRefreshKey}`} driverId={id} />
        </div>
      )}

      {tab === 'profile' && (
        <DriverProfileCard
          driver={driver}
          vehicle={vehicle}
          compensation={driverCompensation}
          balance={balance}
          liveBalance={liveBalance}
          monthLabel={selectedMonth.label}
          onUpdated={(patch) => {
            setDriver((prev) => (prev ? { ...prev, ...patch } : prev));
          }}
        />
      )}
      <ReceiptModal path={receiptPath} onClose={() => setReceiptPath(null)} />
    </div>
  );
}
