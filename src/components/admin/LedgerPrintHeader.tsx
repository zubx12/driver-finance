'use client';

import { formatRangeLabel } from '@/lib/data/dailyLedger';
import { riyadhToday } from '@/lib/dates';
import { formatAmount, formatSar } from '@/lib/format';

export interface PrintSummaryStats {
  rides_count: number;
  cash_revenue: number;
  voucher_revenue: number;
  other_revenue?: number;
  total_revenue: number;
  expenses_total: number;
}

export function LedgerPrintHeader({
  title,
  start,
  end,
  details,
  summary,
}: {
  title: string;
  start: string;
  end: string;
  details: { label: string; primary: string; secondary?: string | null }[];
  summary: PrintSummaryStats;
}) {
  const printedDate = new Date(`${riyadhToday()}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const netRevenue = Number(summary.total_revenue) - Number(summary.expenses_total);

  return (
    <div className="hidden print:block space-y-3 mb-4">
      {/* Corporate Navy Letterhead */}
      <div className="bg-navy text-white [print-color-adjust:exact] rounded-t-lg px-5 py-3.5 flex items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-gold [print-color-adjust:exact]">
            Driver Finance · Corporate Operations Ledger
          </p>
          <h1 className="text-lg font-bold tracking-tight text-white mt-0.5">{title}</h1>
        </div>
        <div className="text-right text-xs text-white/90">
          <p className="font-semibold">Period: {formatRangeLabel(start, end)}</p>
          <p className="text-[11px] text-white/75 mt-0.5">Printed: {printedDate}</p>
        </div>
      </div>

      {/* Driver & Vehicle Details Grid */}
      <div
        className={`border border-slate-300 grid divide-x divide-slate-200 bg-slate-50 [print-color-adjust:exact] ${
          details.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {details.map((item) => (
          <div key={item.label} className="px-3.5 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {item.label}
            </p>
            <p className="text-xs font-bold text-slate-900 mt-0.5">{item.primary}</p>
            {item.secondary && (
              <p className="text-[11px] text-slate-600 mt-0.5">{item.secondary}</p>
            )}
          </div>
        ))}
      </div>

      {/* Compact Period Summary Strip */}
      <div className="border border-slate-300 grid grid-cols-6 divide-x divide-slate-200 text-center">
        {[
          ['Bookings', String(summary.rides_count)],
          ['Cash Revenue', formatSar(summary.cash_revenue)],
          ['Voucher Revenue', formatSar(summary.voucher_revenue)],
          ['Total Revenue', formatSar(summary.total_revenue)],
          ['Total Expenses', formatSar(summary.expenses_total)],
          ['Net Revenue', formatSar(netRevenue)],
        ].map(([label, value]) => (
          <div key={label} className="px-2.5 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {label}
            </p>
            <p className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">
              {label === 'Bookings' ? value : value || formatAmount(0)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LedgerPrintFooter() {
  return (
    <div className="hidden print:flex items-center justify-between text-[10px] text-slate-500 pt-3 mt-4 border-t border-slate-300">
      <span>Driver Finance System · Riyadh Time (UTC+3)</span>
      <span>Verified Operations Statement</span>
    </div>
  );
}
