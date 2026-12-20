'use client';

import {
  Banknote,
  Car,
  CheckCircle2,
  Clock,
  Receipt,
  Scale,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DailyBookingsTable } from '@/components/admin/DailyBookingsTable';
import { formatAmount, formatSar } from '@/lib/format';
import type { DateRange } from '@/lib/dates';
import type { DriverRangeRecords, LedgerPrintConfig } from '@/lib/data/dailyLedger';

export function DriverOverview({
  range,
  records,
  loading,
  error,
  printConfig,
  onOpenReceipt,
  onUpdated,
}: {
  range: DateRange;
  records: DriverRangeRecords | null;
  loading: boolean;
  error: string | null;
  printConfig?: LedgerPrintConfig | null;
  onOpenReceipt?: (path: string) => void;
  onUpdated?: () => void;
}) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-red-600 p-4 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-800">
        The records could not be loaded: {error}
      </p>
    );
  }

  if (loading || !records) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  const s = records.summary;
  const net = Number(s.total_revenue) - Number(s.expenses_total);

  const cards = [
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
      note: `Driver paid ${formatAmount(s.expenses_paid_by_driver)}`,
      icon: Receipt,
      accent: 'text-rose-700 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-950/40',
    },
    {
      label: 'Net Revenue',
      value: formatSar(net),
      note: 'Revenue − Expenses',
      icon: Scale,
      accent: net >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400',
      bg: net >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-rose-50 dark:bg-rose-950/40',
    },
    {
      label: 'Vouchers Outstanding',
      value: formatSar(s.vouchers_outstanding),
      note: Number(s.vouchers_outstanding) > 0 ? 'Pending collection' : 'All vouchers settled',
      icon: Clock,
      accent: Number(s.vouchers_outstanding) > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-ink-soft',
      bg: Number(s.vouchers_outstanding) > 0 ? 'bg-amber-50 dark:bg-amber-950/40' : 'bg-zinc-100 dark:bg-zinc-800',
    },
    {
      label: 'Cash Handed Over',
      value: formatSar(s.handovers_confirmed),
      note: 'Confirmed by the office',
      icon: CheckCircle2,
      accent: 'text-emerald-700 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/40',
    },
  ];

  return (
    <div className="space-y-6 print:space-y-3">
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-3 print:hidden">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Card key={c.label} className="border-line bg-surface">
              <CardHeader className="pb-1 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                  {c.label}
                </CardTitle>
                <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${c.bg}`}>
                  <Icon className={`h-4 w-4 ${c.accent}`} strokeWidth={1.75} />
                </div>
              </CardHeader>
              <CardContent>
                <div className={`text-xl font-bold tabular-nums ${c.accent === 'text-rose-700 dark:text-rose-400' ? 'text-rose-700 dark:text-rose-400' : 'text-ink'}`}>
                  {c.value}
                </div>
                <p className="text-xs text-ink-soft mt-1">{c.note}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <DailyBookingsTable
        rides={records.rides}
        expenses={records.expenses}
        context="driver"
        start={range.start}
        end={range.end}
        printConfig={printConfig}
        onOpenReceipt={onOpenReceipt}
        onUpdated={onUpdated}
        emptyTitle="No rides or expenses for this driver in the selected date range"
      />
    </div>
  );
}
