'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { VoucherPrintSheet } from '@/components/admin/VoucherPrintSheet';
import { vouchersRangeCsv, type RangeRide } from '@/lib/data/dailyLedger';
import { downloadCsv } from '@/lib/csv';
import { useToast } from '@/components/ui/ToastProvider';
import { extractErrorMessage } from '@/lib/http/apiError';
import { addDays, monthOf, riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import { refreshAdminCounts } from '@/lib/data/adminCounts';
import type {
  OutstandingPayerGroup as PayerGroup,
  OutstandingVehicleGroup as VehicleGroup,
  OutstandingVouchersResult,
  VoucherRideItem as VoucherRide,
  VoucherStatusFilter,
} from '@/lib/admin/adminPanelTypes';
import {
  AlertTriangle,
  Building,
  Car,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Printer,
} from 'lucide-react';

const CACHE_TTL_MS = 30_000;
const voucherCache = new Map<string, { at: number; rides: VoucherRide[] }>();

function voucherCacheKey(status: VoucherStatusFilter, from: string, to: string) {
  return `${status}:${from}:${to}`;
}

export default function OutstandingPaymentsPage({
  initialData,
}: {
  initialData?: OutstandingVouchersResult;
}) {
  const toast = useToast();
  const today = riyadhToday();
  const [rides, setRides] = useState<VoucherRide[]>(initialData?.rides ?? []);
  const [statusFilter, setStatusFilter] = useState<VoucherStatusFilter>('outstanding');
  const [payerFilter, setPayerFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [monthValue, setMonthValue] = useState<string>('');
  const [loading, setLoading] = useState(!initialData);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [collectingPayerId, setCollectingPayerId] = useState<string | null>(null);
  const [expandedPayer, setExpandedPayer] = useState<string | null>(null);
  const [view, setView] = useState<'payer' | 'vehicle' | 'all'>('payer');

  const seededRef = useRef(Boolean(initialData));

  const load = useCallback(
    async (opts?: { force?: boolean; signal?: AbortSignal }) => {
      const key = voucherCacheKey(statusFilter, fromDate, toDate);
      if (!opts?.force) {
        const hit = voucherCache.get(key);
        if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
          setRides(hit.rides);
          setLoading(false);
          return;
        }
      }
      const params = new URLSearchParams({ status: statusFilter });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await fetch(`/api/admin/outstanding?${params.toString()}`, {
        signal: opts?.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as OutstandingVouchersResult;
        const nextRides = data.rides || [];
        voucherCache.set(key, { at: Date.now(), rides: nextRides });
        setRides(nextRides);
      }
      setLoading(false);
    },
    [statusFilter, fromDate, toDate]
  );

  useEffect(() => {
    if (initialData) {
      const key = voucherCacheKey('outstanding', '', '');
      if (!voucherCache.has(key)) {
        voucherCache.set(key, { at: Date.now(), rides: initialData.rides });
      }
    }
  }, [initialData]);

  useEffect(() => {
    if (seededRef.current) {
      seededRef.current = false;
      return;
    }
    const controller = new AbortController();
    load({ signal: controller.signal }).catch(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [load]);

  const payerNames = useMemo(
    () => Array.from(new Set(rides.map((r) => r.payer_name))).sort((a, b) => a.localeCompare(b)),
    [rides]
  );

  const filteredRides = useMemo(() => {
    if (payerFilter === 'all') return rides;
    return rides.filter((r) => r.payer_name === payerFilter);
  }, [rides, payerFilter]);

  const byPayer = useMemo<PayerGroup[]>(() => {
    const map: Record<string, PayerGroup> = {};
    for (const r of filteredRides) {
      const key = r.payer_id || 'no-payer';
      if (!map[key]) {
        map[key] = { payer_id: key, payer_name: r.payer_name, total: 0, count: 0, rides: [] };
      }
      map[key].total += r.amount;
      map[key].count += 1;
      map[key].rides.push(r);
    }
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [filteredRides]);

  const byVehicle = useMemo<VehicleGroup[]>(() => {
    const map: Record<string, VehicleGroup> = {};
    for (const r of filteredRides) {
      const key = r.vehicle_plate || r.vehicle_make || 'unknown';
      if (!map[key]) {
        map[key] = {
          vehicle_id: key,
          vehicle_plate: r.vehicle_plate,
          vehicle_name: `${r.vehicle_make} ${r.vehicle_model}`.trim() || 'Vehicle',
          total: 0,
          count: 0,
          driver_name: r.driver_name,
        };
      }
      map[key].total += r.amount;
      map[key].count += 1;
    }
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [filteredRides]);

  const totalAmount = filteredRides.reduce((s, r) => s + r.amount, 0);

  const markCollected = async (rideId: string) => {
    setUpdatingId(rideId);
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const { error } = await supabase
        .from('rides')
        .update({
          payment_status: 'Collected',
          collected_by: session?.user?.id ?? null,
          collected_by_name: 'Admin',
          collected_by_role: 'admin',
          collected_at: new Date().toISOString(),
        })
        .eq('id', rideId);
      if (error) throw new Error(extractErrorMessage(error, 'Could not mark voucher collected.'));
      voucherCache.clear();
      await load({ force: true });
      toast.success('Voucher marked as collected');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Could not mark voucher collected.'));
    } finally {
      setUpdatingId(null);
    }
  };

  const markPayerCollected = async (payerGroup: PayerGroup) => {
    const unpaidIds = payerGroup.rides
      .filter((r) => r.payment_status !== 'Collected')
      .map((r) => r.id);
    if (unpaidIds.length === 0) return;
    setCollectingPayerId(payerGroup.payer_id);
    try {
      const res = await fetch('/api/admin/collect-company-vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payerId: payerGroup.payer_id,
          payerName: payerGroup.payer_name,
          from: fromDate || null,
          to: toDate || null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.message ?? 'Could not mark vouchers collected.');
      voucherCache.clear();
      refreshAdminCounts();
      await load({ force: true });
      toast.success(
        `Collected ${body.collected ?? unpaidIds.length} voucher${unpaidIds.length === 1 ? '' : 's'} by Office`,
        `${payerGroup.payer_name} · ${formatSar(payerGroup.total)}`
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Could not mark vouchers collected.'));
    } finally {
      setCollectingPayerId(null);
    }
  };

  const overdueCutoff = addDays(today, -30);
  const daysSince = (dateStr: string) =>
    Math.floor(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dateStr}T00:00:00Z`)) /
        (1000 * 60 * 60 * 24)
    );

  const overdueRides = filteredRides.filter(
    (r) => r.payment_status !== 'Collected' && r.ride_date < overdueCutoff
  );
  const overdueTotal = overdueRides.reduce((s, r) => s + r.amount, 0);

  const printRangeStart =
    fromDate ||
    filteredRides[0]?.ride_date ||
    today;
  const printRangeEnd =
    toDate ||
    filteredRides[filteredRides.length - 1]?.ride_date ||
    today;

  const printRides: RangeRide[] = filteredRides.map((r) => ({
    id: r.id,
    ride_date: r.ride_date,
    amount: r.amount,
    payment_method: 'Voucher',
    payment_status: r.payment_status,
    payer_name: r.payer_name,
    driver_name: r.driver_name,
    vehicle_plate: r.vehicle_plate,
    reference: r.reference,
  }));

  const exportCsv = () => {
    const label =
      payerFilter === 'all'
        ? `Fleet Voucher Statement (${statusFilter})`
        : `Voucher Statement — ${payerFilter} (${statusFilter})`;
    downloadCsv(
      `vouchers-${payerFilter === 'all' ? 'all' : payerFilter.replace(/[^A-Za-z0-9_-]/g, '-')}-${printRangeStart}-to-${printRangeEnd}.csv`,
      vouchersRangeCsv(label, { start: printRangeStart, end: printRangeEnd }, printRides)
    );
  };

  const formatDate = (d: string) =>
    new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <VoucherPrintSheet
        title={
          payerFilter === 'all'
            ? 'FLEET VOUCHER STATEMENT'
            : `VOUCHER STATEMENT — ${payerFilter.toUpperCase()}`
        }
        start={printRangeStart}
        end={printRangeEnd}
        details={[
          {
            label: 'Payer Filter',
            primary: payerFilter === 'all' ? 'All Payers' : payerFilter,
            secondary: `${byPayer.length} payer${byPayer.length === 1 ? '' : 's'}`,
          },
          {
            label: 'Status Filter',
            primary:
              statusFilter === 'outstanding'
                ? 'Outstanding Only'
                : statusFilter === 'collected'
                  ? 'Collected Only'
                  : 'All Vouchers',
            secondary: `${filteredRides.length} voucher${filteredRides.length === 1 ? '' : 's'}`,
          },
          {
            label: 'Statement Total',
            primary: formatSar(totalAmount),
            secondary: `${byVehicle.length} vehicle${byVehicle.length === 1 ? '' : 's'}`,
          },
        ]}
        rides={printRides}
        showDriver
        showVehicle
      />

      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Vouchers</h1>
          <p className="text-ink-soft text-sm">Voucher rides grouped by payer — filter, print statements, and mark collected</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredRides.length === 0 || loading}
            onClick={exportCsv}
            className="h-9 rounded-lg gap-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Save CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredRides.length === 0 || loading}
            onClick={() => window.print()}
            className="h-9 rounded-lg gap-1.5 text-xs font-semibold"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Vouchers
          </Button>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="rounded-xl border border-line bg-surface p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['outstanding', 'Outstanding'],
              ['collected', 'Collected'],
              ['all', 'All Vouchers'],
            ] as [VoucherStatusFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setLoading(true);
                setStatusFilter(id);
              }}
              className={`h-9 px-3 rounded-lg text-xs font-semibold border ${
                statusFilter === id
                  ? 'bg-navy text-white border-navy'
                  : 'bg-surface text-ink border-line hover:bg-zinc-50 dark:hover:bg-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
            <span>Payer</span>
            <select
              value={payerFilter}
              onChange={(e) => setPayerFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-navy/20"
            >
              <option value="all">All Payers</option>
              {payerNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
            <span>Month</span>
            <input
              type="month"
              value={monthValue}
              max={today.slice(0, 7)}
              onChange={(e) => {
                const m = e.target.value;
                setLoading(true);
                setMonthValue(m);
                if (!m) {
                  setFromDate('');
                  setToDate('');
                } else {
                  const bounds = monthOf(`${m}-01`);
                  setFromDate(bounds.start);
                  setToDate(bounds.end > today ? today : bounds.end);
                }
              }}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink tabular-nums"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
            <span>From</span>
            <input
              type="date"
              value={fromDate}
              max={today}
              onChange={(e) => {
                setLoading(true);
                setMonthValue('');
                setFromDate(e.target.value);
              }}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink tabular-nums"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
            <span>To</span>
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              max={today}
              onChange={(e) => {
                setLoading(true);
                setMonthValue('');
                setToDate(e.target.value);
              }}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink tabular-nums"
            />
          </label>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-3 print:hidden">
        <Card className="border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
              {statusFilter === 'collected' ? 'Total Collected' : statusFilter === 'all' ? 'Total Vouchers' : 'Total Outstanding'}
            </CardTitle>
            <Clock className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-600 tabular-nums">{formatSar(totalAmount)}</div>
            <p className="text-xs text-zinc-500 mt-1">
              {filteredRides.length} voucher{filteredRides.length !== 1 ? 's' : ''} · {byPayer.length} payer{byPayer.length !== 1 ? 's' : ''}
            </p>
          </CardContent>
        </Card>

        <Card className={overdueTotal > 0 ? 'border-rose-200 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20' : ''}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Overdue (&gt;30 days)</CardTitle>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold tabular-nums ${overdueTotal > 0 ? 'text-rose-600' : 'text-zinc-400'}`}>
              {formatSar(overdueTotal)}
            </div>
            <p className="text-xs text-zinc-500 mt-1">{overdueRides.length} overdue</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Vehicles</CardTitle>
            <Car className="h-4 w-4 text-navy dark:text-gold" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy dark:text-gold tabular-nums">{byVehicle.length}</div>
            <p className="text-xs text-zinc-500 mt-1">vehicle{byVehicle.length !== 1 ? 's' : ''} matching filter</p>
          </CardContent>
        </Card>
      </div>

      {/* View Toggle */}
      <div className="flex bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl w-fit print:hidden">
        {(['payer', 'vehicle', 'all'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg capitalize ${
              view === v ? 'bg-white dark:bg-zinc-700 shadow-sm text-zinc-900 dark:text-zinc-100' : 'text-zinc-500'
            }`}
          >
            {v === 'payer' ? 'By Payer' : v === 'vehicle' ? 'By Vehicle' : 'All Vouchers'}
          </button>
        ))}
      </div>

      <div className="print:hidden">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-20 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredRides.length === 0 ? (
          <Card>
            <CardContent className="text-center py-12 text-zinc-400">
              <CheckCircle className="h-10 w-10 mx-auto mb-3 text-emerald-400" />
              <p className="font-medium text-lg">No Matching Vouchers</p>
              <p className="text-sm mt-1">Adjust status, payer, or date filters above.</p>
            </CardContent>
          </Card>
        ) : (
          <>
            {view === 'payer' && (
              <div className="space-y-3">
                {byPayer.map((group) => {
                  const isExpanded = expandedPayer === group.payer_id;
                  const unpaidRides = group.rides.filter((r) => r.payment_status !== 'Collected');
                  const unpaidCount = unpaidRides.length;
                  const officeFlaggedCount = unpaidRides.filter(
                    (r) => r.collection_mode === 'office'
                  ).length;
                  return (
                    <Card key={group.payer_id} className="border-zinc-200 dark:border-zinc-800 overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30">
                        <button
                          type="button"
                          onClick={() => setExpandedPayer(isExpanded ? null : group.payer_id)}
                          className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <div className="h-10 w-10 rounded-full bg-navy/10 dark:bg-slate-800 flex items-center justify-center shrink-0">
                            <Building className="h-5 w-5 text-navy dark:text-gold" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-base truncate">{group.payer_name}</p>
                              {officeFlaggedCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-navy/10 text-navy dark:text-gold">
                                  {officeFlaggedCount} Office Collects
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-zinc-500">
                              {group.count} voucher{group.count !== 1 ? 's' : ''}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-3 shrink-0">
                          {unpaidCount > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={collectingPayerId === group.payer_id}
                              onClick={() => void markPayerCollected(group)}
                              className="h-8 px-3 text-xs gap-1 bg-navy hover:bg-navy-deep text-white print:hidden"
                            >
                              <CheckCircle className="h-3.5 w-3.5 text-gold" />
                              {collectingPayerId === group.payer_id
                                ? 'Collecting…'
                                : `Collect All (${unpaidCount})`}
                            </Button>
                          )}
                          <span className="text-lg font-bold text-amber-600 tabular-nums">{formatSar(group.total)}</span>
                          <button
                            type="button"
                            aria-label="Toggle details"
                            onClick={() => setExpandedPayer(isExpanded ? null : group.payer_id)}
                            className="p-1 text-zinc-400 cursor-pointer"
                          >
                            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-zinc-100 dark:border-zinc-800">
                          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                            {group.rides.map((ride) => {
                              const isCollected = ride.payment_status === 'Collected';
                              const daysDiff = daysSince(ride.ride_date);
                              return (
                                <div key={ride.id} className="flex items-center justify-between px-6 py-3 pl-16">
                                  <div>
                                    <p className="text-sm font-medium">{ride.driver_name}</p>
                                    <p className="text-xs text-zinc-500">
                                      {formatDate(ride.ride_date)} · {ride.vehicle_plate}
                                      {ride.reference ? ` · Ref: ${ride.reference}` : ''}
                                      {ride.collection_mode === 'office' && !isCollected && (
                                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-navy/10 text-navy dark:text-gold font-semibold">
                                          Office collects
                                        </span>
                                      )}
                                      {!isCollected && daysDiff > 30 && (
                                        <span className="ml-1 text-rose-500 font-medium">({daysDiff}d overdue)</span>
                                      )}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="font-semibold text-amber-600 tabular-nums">{formatSar(ride.amount)}</span>
                                    {isCollected ? (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-100 text-emerald-700">
                                        Collected
                                      </span>
                                    ) : (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-xs gap-1 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                                        disabled={updatingId === ride.id}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void markCollected(ride.id);
                                        }}
                                      >
                                        <CheckCircle className="h-3 w-3" />
                                        {updatingId === ride.id ? '...' : 'Collected'}
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {unpaidCount > 0 && (
                            <div className="px-6 py-3 bg-zinc-50/50 dark:bg-zinc-900/20 border-t border-zinc-100 dark:border-zinc-800">
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-xs gap-1 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                                onClick={() => void markPayerCollected(group)}
                              >
                                <CheckCircle className="h-3 w-3" />
                                Mark All {unpaidCount} Collected
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}

            {view === 'vehicle' && (
              <div className="space-y-3">
                {byVehicle.map((group) => (
                  <Card key={group.vehicle_id} className="border-zinc-200 dark:border-zinc-800">
                    <CardContent className="flex items-center justify-between p-6">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-navy/10 dark:bg-slate-800 flex items-center justify-center">
                          <Car className="h-5 w-5 text-navy dark:text-gold" />
                        </div>
                        <div>
                          <p className="font-semibold">{group.vehicle_name}</p>
                          <p className="text-xs text-zinc-500">
                            {group.vehicle_plate} · Driver: {group.driver_name}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-bold text-amber-600 tabular-nums">{formatSar(group.total)}</p>
                        <p className="text-xs text-zinc-500">
                          {group.count} voucher{group.count !== 1 ? 's' : ''}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {view === 'all' && (
              <Card className="border-zinc-200 dark:border-zinc-800">
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-white uppercase bg-navy">
                        <tr>
                          <th className="px-6 py-3 font-semibold">Date</th>
                          <th className="px-6 py-3 font-semibold">Driver</th>
                          <th className="px-6 py-3 font-semibold">Payer</th>
                          <th className="px-6 py-3 font-semibold">Vehicle</th>
                          <th className="px-6 py-3 font-semibold">Ref</th>
                          <th className="px-6 py-3 font-semibold">Amount</th>
                          <th className="px-6 py-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {filteredRides.map((ride) => (
                          <tr key={ride.id}>
                            <td className="px-6 py-4 whitespace-nowrap">{formatDate(ride.ride_date)}</td>
                            <td className="px-6 py-4 whitespace-nowrap font-medium">{ride.driver_name}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-navy dark:text-gold font-medium">{ride.payer_name}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-zinc-500 text-xs">{ride.vehicle_plate}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-zinc-500">{ride.reference || '—'}</td>
                            <td className="px-6 py-4 whitespace-nowrap font-bold text-amber-600 tabular-nums">{formatSar(ride.amount)}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-right">
                              {ride.payment_status === 'Collected' ? (
                                <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-100 text-emerald-700">
                                  Collected
                                </span>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs gap-1 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                                  disabled={updatingId === ride.id}
                                  onClick={() => void markCollected(ride.id)}
                                >
                                  <CheckCircle className="h-3 w-3" />
                                  {updatingId === ride.id ? '...' : 'Collected'}
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
