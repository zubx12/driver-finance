'use client';
import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle, DollarSign, Users, Activity, Scale, RefreshCw } from 'lucide-react';
import { getAdminDashboardKPIs, getDailyTotals } from '@/lib/data/dailySummary';
import { riyadhToday, addDays, monthOf, previousMonth } from '@/lib/dates';
import { createClient } from '@/lib/supabase/client';
import { formatSar } from '@/lib/format';
import { AdminLiveBanner, AdminComplianceCard } from './AdminLiveBanner';

const RevenueChart = dynamic(() => import('./revenue-chart'), {
  ssr: false,
  loading: () => <div className="h-[220px] flex items-center justify-center text-zinc-400 text-sm">Loading chart…</div>
});
type Period = 'this_week' | 'this_month' | 'last_month';

const PERIOD_LABEL: Record<Period, string> = {
  this_week: 'Last 7 days',
  this_month: 'This month so far',
  last_month: 'Last month',
};

function periodRange(p: Period, today: string) {
  switch (p) {
    case 'this_week': return { start: addDays(today, -6), end: today };
    case 'this_month': return { start: monthOf(today).start, end: today };
    case 'last_month': return previousMonth(today);
  }
}

interface Kpis { totalRevenue: number; totalExpenses: number; beforeDriverPay: number; activeDrivers: number; }
interface DashboardData {
  kpis: Kpis;
  chartData: { date: string; revenue: number; expenses: number }[];
  range: { start: string; end: string };
}

async function loadDashboard(period: Period): Promise<DashboardData> {
  const today = riyadhToday();
  const range = periodRange(period, today);
  const supabase = createClient();

  // Errors are thrown, never shown as zeros.
  const [vehicleKpis, activeCount, daily] = await Promise.all([
    getAdminDashboardKPIs(range.start, range.end),
    supabase.from('drivers').select('id', { count: 'exact', head: true }).eq('status', 'Active'),
    getDailyTotals(range.start, range.end),
  ]);
  if (activeCount.error) throw new Error(activeCount.error.message);

  // One point per day of the period, including days without entries.
  const byDate = new Map(daily.map(d => [d.date, d]));
  const chartData: DashboardData['chartData'] = [];
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
    const row = byDate.get(d);
    chartData.push({
      date: new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      revenue: row?.revenue ?? 0,
      expenses: row?.expenses ?? 0,
    });
  }

  return {
    kpis: {
      totalRevenue: vehicleKpis.reduce((s, v) => s + v.financials.totalRevenue, 0),
      totalExpenses: vehicleKpis.reduce((s, v) => s + v.financials.totalExpenses, 0),
      beforeDriverPay: vehicleKpis.reduce((s, v) => s + v.financials.netRevenue, 0),
      activeDrivers: activeCount.count ?? 0,
    },
    chartData,
    range,
  };
}

const fmt = formatSar;
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function AdminOverview() {
  const [period, setPeriod] = useState<Period>('this_month');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    loadDashboard(period)
      .then(d => { if (current) { setData(d); setError(null); } })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : 'The dashboard could not be loaded.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [period, reloadKey]);

  const changePeriod = (p: Period) => {
    if (p === period) return;
    setLoading(true);
    setPeriod(p);
  };
  // Used by "Retry" and by the live "new data" banner.
  const reload = useCallback(() => {
    setLoading(true);
    setReloadKey(k => k + 1);
  }, []);

  const label = PERIOD_LABEL[period];
  const rangeText = data ? `${shortDate(data.range.start)} – ${shortDate(data.range.end)}` : '';

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
        <p className="text-zinc-500 dark:text-zinc-400">
          {label}{rangeText && ` · ${rangeText}`} · all vehicles
        </p>
        <div className="flex gap-2 mt-4" role="group" aria-label="Period">
          {(['this_week', 'this_month', 'last_month'] as Period[]).map(p => (
            <button key={p} onClick={() => changePeriod(p)} aria-pressed={period === p}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${period === p ? 'bg-navy text-white' : 'bg-surface border border-line dark:bg-slate-900 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
              {p === 'this_week' ? 'Last 7 Days' : p === 'this_month' ? 'This Month' : 'Last Month'}
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-danger dark:text-red-400">
          <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} />
          <span className="flex-1">The figures could not be loaded: {error}</span>
          <button onClick={reload} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-950/40">
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} />Retry
          </button>
        </div>
      )}

      {!data && loading ? (
        <div className="p-8 text-center text-slate-500">Loading dashboard…</div>
      ) : data && (
        <div className={`space-y-8 ${loading ? 'opacity-50 pointer-events-none' : ''}`} aria-busy={loading}>
          {/* Live new-data refresh alert strip (only visible when new driver data syncs) */}
          <AdminLiveBanner onRefresh={reload} />

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card className="border-line bg-surface dark:bg-slate-900 dark:border-slate-800">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Total Revenue</CardTitle>
                <div className="h-9 w-9 rounded-lg bg-navy/10 dark:bg-slate-800 flex items-center justify-center">
                  <DollarSign className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-navy dark:text-white">{fmt(data.kpis.totalRevenue)}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
              </CardContent>
            </Card>

            <Card className="border-line bg-surface dark:bg-slate-900 dark:border-slate-800">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Vehicle Expenses</CardTitle>
                <div className="h-9 w-9 rounded-lg bg-red-50 dark:bg-red-950/30 flex items-center justify-center">
                  <Activity className="h-5 w-5 text-danger dark:text-red-400" strokeWidth={1.75} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-danger dark:text-red-400">{fmt(data.kpis.totalExpenses)}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
              </CardContent>
            </Card>

            <Card className="border-line bg-surface dark:bg-slate-900 dark:border-slate-800">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Before Driver Pay</CardTitle>
                <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center">
                  <Scale className="h-5 w-5 text-success dark:text-emerald-400" strokeWidth={1.75} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-success dark:text-emerald-400">{fmt(data.kpis.beforeDriverPay)}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Revenue − vehicle expenses. Driver pay and office costs are not deducted yet.
                </p>
              </CardContent>
            </Card>

            <Card className="border-line bg-surface dark:bg-slate-900 dark:border-slate-800">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-slate-600 dark:text-slate-400">Active Drivers</CardTitle>
                <div className="h-9 w-9 rounded-lg bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center">
                  <Users className="h-5 w-5 text-gold" strokeWidth={1.75} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-ink dark:text-white">{data.kpis.activeDrivers}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Driver accounts set to Active</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-line bg-surface dark:bg-slate-900 dark:border-slate-800">
            <CardHeader>
              <CardTitle>Revenue vs Vehicle Expenses · {label}</CardTitle>
            </CardHeader>
            <CardContent className="pl-2">
              {data.chartData.some(d => d.revenue || d.expenses) ? (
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
      )}
    </div>
  );
}
