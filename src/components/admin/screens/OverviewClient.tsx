'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertCircle,
  DollarSign,
  Users,
  Activity,
  Scale,
  RefreshCw,
  ArrowRight,
  Wallet,
  Receipt,
  Ticket,
  Inbox,
} from 'lucide-react';
import { AnimatedMetric } from '@/components/admin/AnimatedMetric';
import { useAdminCounts } from '@/lib/data/adminCounts';
import { useAdminRealtime } from '@/lib/realtime/AdminRealtimeContext';
import { AdminLiveBanner, AdminComplianceCard } from '@/app/admin/AdminLiveBanner';
import type { OverviewDashboardData, OverviewPeriod } from '@/lib/admin/adminPanelTypes';

const RevenueChart = dynamic(() => import('@/app/admin/revenue-chart'), {
  ssr: false,
  loading: () => (
    <div className="h-[272px] flex items-center justify-center text-zinc-400 text-sm">
      Loading chart…
    </div>
  ),
});

const PERIOD_LABEL: Record<OverviewPeriod, string> = {
  this_week: 'Last 7 days',
  this_month: 'This month so far',
  last_month: 'Last month',
};

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const CACHE_TTL_MS = 30_000;
const periodCache = new Map<OverviewPeriod, { at: number; data: OverviewDashboardData }>();

export function OverviewClient({
  initialData,
}: {
  initialData?: OverviewDashboardData;
}) {
  const [period, setPeriod] = useState<OverviewPeriod>(initialData?.period ?? 'this_month');
  const [data, setData] = useState<OverviewDashboardData | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const seededRef = useRef(Boolean(initialData));
  const lastReloadKeyRef = useRef(0);

  useEffect(() => {
    if (initialData && !periodCache.has(initialData.period)) {
      periodCache.set(initialData.period, { at: Date.now(), data: initialData });
    }
  }, [initialData]);

  useEffect(() => {
    const isExplicitReload = reloadKey !== lastReloadKeyRef.current;
    lastReloadKeyRef.current = reloadKey;

    if (seededRef.current && !isExplicitReload) {
      seededRef.current = false;
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function load() {
      if (!isExplicitReload) {
        const hit = periodCache.get(period);
        if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
          if (active) {
            setData(hit.data);
            setError(null);
            setLoading(false);
          }
          return;
        }
      }

      const res = await fetch(`/api/admin/overview?period=${period}`, {
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'The dashboard could not be loaded.');
      }
      const next = body as OverviewDashboardData;
      periodCache.set(period, { at: Date.now(), data: next });
      if (active) {
        setData(next);
        setError(null);
        setLoading(false);
      }
    }

    load().catch((err) => {
      if (!active || (err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'The dashboard could not be loaded.');
      setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [period, reloadKey]);

  const changePeriod = (p: OverviewPeriod) => {
    if (p === period) return;
    const hit = periodCache.get(p);
    if (!hit) setLoading(true);
    setPeriod(p);
  };

  const reload = useCallback(() => {
    periodCache.delete(period);
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, [period]);

  const counts = useAdminCounts();
  const { isConnected } = useAdminRealtime();
  const label = PERIOD_LABEL[period];
  const rangeText = data
    ? `${shortDate(data.range.start)} – ${shortDate(data.range.end)}`
    : '';
  const marginPct =
    data && data.kpis.totalRevenue > 0
      ? Math.round((data.kpis.beforeDriverPay / data.kpis.totalRevenue) * 1000) / 10
      : null;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-3xl font-bold tracking-tight text-ink dark:text-white">Overview</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface dark:bg-slate-900 dark:border-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-ink-soft">
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              />
              {isConnected ? 'Live' : 'Synced'}
            </span>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {label}
            {rangeText && ` · ${rangeText}`} · all vehicles
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <div
            className="inline-flex rounded-xl border border-line bg-surface dark:bg-slate-900 dark:border-slate-800 p-1 shadow-2xs"
            role="group"
            aria-label="Period"
          >
            {(['this_week', 'this_month', 'last_month'] as OverviewPeriod[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => changePeriod(p)}
                aria-pressed={period === p}
                className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  period === p
                    ? 'bg-navy text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-navy dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                {p === 'this_week'
                  ? 'Last 7 Days'
                  : p === 'this_month'
                    ? 'This Month'
                    : 'Last Month'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={reload}
            disabled={loading}
            title="Refresh dashboard"
            aria-label="Refresh dashboard"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface dark:bg-slate-900 dark:border-slate-800 text-navy dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-danger dark:text-red-400 animate-slide-down"
        >
          <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} />
          <span className="flex-1">The figures could not be loaded: {error}</span>
          <button
            type="button"
            onClick={reload}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
            Retry
          </button>
        </div>
      )}

      {!data && loading ? (
        <div className="space-y-5" aria-busy="true">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 rounded-2xl border border-line bg-surface dark:bg-slate-900 animate-pulse p-5 space-y-3"
              >
                <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-7 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-28 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            ))}
          </div>
          <div className="h-80 rounded-2xl border border-line bg-surface dark:bg-slate-900 animate-pulse" />
        </div>
      ) : (
        data && (
          <div
            className={`space-y-5 transition-opacity duration-200 ${
              loading ? 'opacity-60 pointer-events-none' : 'opacity-100'
            }`}
            aria-busy={loading}
          >
            <AdminLiveBanner onRefresh={reload} />

            {/* Staggered Interactive KPI Strip */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Link href="/admin/reports" className="group block">
                <Card
                  style={{ animationDelay: '0ms' }}
                  className="animate-enter-up relative overflow-hidden border-line bg-surface dark:bg-slate-900 dark:border-slate-800 h-full transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:border-navy/30 dark:hover:border-gold/40"
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-navy dark:bg-sky-400" />
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Total Revenue
                    </CardTitle>
                    <div className="h-9 w-9 rounded-lg bg-navy/10 dark:bg-slate-800 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                      <DollarSign className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums text-navy dark:text-white">
                      <AnimatedMetric value={data.kpis.totalRevenue} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>Cash &amp; voucher rides</span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 text-navy dark:text-gold" />
                    </div>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/admin/inbox?tab=expenses" className="group block">
                <Card
                  style={{ animationDelay: '50ms' }}
                  className="animate-enter-up relative overflow-hidden border-line bg-surface dark:bg-slate-900 dark:border-slate-800 h-full transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:border-rose-300 dark:hover:border-rose-800"
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-danger dark:bg-red-400" />
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Vehicle Expenses
                    </CardTitle>
                    <div className="h-9 w-9 rounded-lg bg-red-50 dark:bg-red-950/30 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                      <Activity className="h-5 w-5 text-danger dark:text-red-400" strokeWidth={1.75} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums text-danger dark:text-red-400">
                      <AnimatedMetric value={data.kpis.totalExpenses} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>Fuel, maintenance &amp; tolls</span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 text-danger dark:text-red-400" />
                    </div>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/admin/payroll" className="group block">
                <Card
                  style={{ animationDelay: '100ms' }}
                  className="animate-enter-up relative overflow-hidden border-line bg-surface dark:bg-slate-900 dark:border-slate-800 h-full transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:border-emerald-300 dark:hover:border-emerald-800"
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-success dark:bg-emerald-400" />
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Before Driver Pay
                    </CardTitle>
                    <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                      <Scale className="h-5 w-5 text-success dark:text-emerald-400" strokeWidth={1.75} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-bold tabular-nums text-success dark:text-emerald-400">
                        <AnimatedMetric value={data.kpis.beforeDriverPay} />
                      </span>
                      {marginPct !== null && (
                        <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-success dark:text-emerald-300 tabular-nums">
                          {marginPct}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>Net before driver split</span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 text-success dark:text-emerald-400" />
                    </div>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/admin/drivers" className="group block">
                <Card
                  style={{ animationDelay: '150ms' }}
                  className="animate-enter-up relative overflow-hidden border-line bg-surface dark:bg-slate-900 dark:border-slate-800 h-full transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:border-amber-300 dark:hover:border-gold/40"
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-gold" />
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Active Drivers
                    </CardTitle>
                    <div className="h-9 w-9 rounded-lg bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                      <Users className="h-5 w-5 text-gold" strokeWidth={1.75} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums text-ink dark:text-white">
                      <AnimatedMetric value={data.kpis.activeDrivers} kind="integer" />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>Active fleet accounts</span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 text-gold" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            </div>

            {/* Action Snapshot Strip */}
            <div
              style={{ animationDelay: '180ms' }}
              className="animate-enter-up grid grid-cols-2 lg:grid-cols-4 gap-3"
            >
              {[
                {
                  label: 'Handovers Waiting',
                  value: counts?.handovers ?? 0,
                  href: '/admin/inbox?tab=handovers',
                  icon: Inbox,
                  accent: (counts?.handovers ?? 0) > 0 ? 'text-warning' : 'text-ink',
                },
                {
                  label: 'Expenses to Review',
                  value: counts?.expenses ?? 0,
                  href: '/admin/inbox?tab=expenses',
                  icon: Receipt,
                  accent: (counts?.expenses ?? 0) > 0 ? 'text-warning' : 'text-ink',
                },
                {
                  label: 'Open Vouchers',
                  value: counts?.vouchers_outstanding ?? 0,
                  href: '/admin/vouchers',
                  icon: Ticket,
                  accent: (counts?.vouchers_outstanding ?? 0) > 0 ? 'text-navy dark:text-gold' : 'text-ink',
                },
                {
                  label: 'Driver Payroll',
                  value: null,
                  subtitle: 'Pay salaries & advances',
                  href: '/admin/payroll',
                  icon: Wallet,
                  accent: 'text-emerald-700 dark:text-emerald-400',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface dark:bg-slate-900 dark:border-slate-800 px-4 py-3 transition-all duration-150 hover:border-navy/30 hover:bg-canvas/70 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-8 w-8 rounded-lg bg-canvas dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <Icon className="h-4 w-4 text-navy dark:text-gold" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink-soft truncate">{item.label}</p>
                        {item.subtitle ? (
                          <p className={`text-xs font-bold truncate ${item.accent}`}>{item.subtitle}</p>
                        ) : (
                          <p className={`text-base font-bold tabular-nums ${item.accent}`}>
                            {item.value}
                          </p>
                        )}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 shrink-0 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-navy dark:group-hover:text-gold" />
                  </Link>
                );
              })}
            </div>

            <Card
              style={{ animationDelay: '220ms' }}
              className="animate-enter-up border-line bg-surface dark:bg-slate-900 dark:border-slate-800"
            >
              <CardHeader className="pb-2">
                <CardTitle>Revenue vs Vehicle Expenses · {label}</CardTitle>
              </CardHeader>
              <CardContent className="pl-2">
                {data.chartData.some((d) => d.revenue || d.expenses) ? (
                  <RevenueChart data={data.chartData} />
                ) : (
                  <div className="h-48 flex items-center justify-center text-slate-400 text-sm">
                    No rides or expenses in this period.
                  </div>
                )}
              </CardContent>
            </Card>

            <AdminComplianceCard />
          </div>
        )
      )}
    </div>
  );
}
