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
  showHeader = true,
  showInfoStrip = true,
  showSummaryStrip = true,
}: {
  title: string;
  start: string;
  end: string;
  details: { label: string; primary: string; secondary?: string | null }[];
  summary: PrintSummaryStats;
  showHeader?: boolean;
  showInfoStrip?: boolean;
  showSummaryStrip?: boolean;
}) {
  if (!showHeader && !showInfoStrip && !showSummaryStrip) return null;

  const printedDate = new Date(`${riyadhToday()}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const netRevenue = Number(summary.total_revenue) - Number(summary.expenses_total);

  return (
    <div className="hidden print:block space-y-3 mb-4">
      {showHeader && (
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
      )}

      {showInfoStrip && details.length > 0 && (
        <div
          className={`border border-slate-300 grid divide-x divide-slate-200 bg-slate-50 [print-color-adjust:exact] ${
            details.length === 4
              ? 'grid-cols-4'
              : details.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3'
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
      )}

      {showSummaryStrip && (
        <div className="border border-slate-300 grid grid-cols-6 divide-x divide-slate-200 text-center [print-color-adjust:exact]">
          {[
            { label: 'Bookings', value: String(summary.rides_count), bg: 'bg-slate-50', text: 'text-slate-900' },
            { label: 'Cash Revenue', value: formatSar(summary.cash_revenue), bg: 'bg-emerald-50/70', text: 'text-emerald-800' },
            { label: 'V (Vouchers)', value: formatSar(summary.voucher_revenue), bg: 'bg-amber-50/70', text: 'text-amber-800' },
            { label: 'Total Revenue', value: formatSar(summary.total_revenue), bg: 'bg-sky-50/60', text: 'text-navy' },
            { label: 'Expenses', value: formatSar(summary.expenses_total), bg: 'bg-rose-50/70', text: 'text-rose-800' },
            { label: 'Net Revenue', value: formatSar(netRevenue), bg: 'bg-slate-100', text: 'text-slate-950' },
          ].map((tile) => (
            <div key={tile.label} className={`px-2.5 py-2 ${tile.bg}`}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {tile.label}
              </p>
              <p className={`text-xs font-bold tabular-nums mt-0.5 ${tile.text}`}>
                {tile.label === 'Bookings' ? tile.value : tile.value || formatAmount(0)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LedgerPrintFooter({
  showSignatureBlock = false,
}: {
  showSignatureBlock?: boolean;
}) {
  return (
    <div className="hidden print:block mt-6 space-y-5">
      {showSignatureBlock && (
        <div className="grid grid-cols-3 gap-8 pt-6 border-t border-slate-300 text-center text-[11px] text-slate-700 break-inside-avoid">
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Prepared By (Admin)</p>
          </div>
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Driver Signature</p>
          </div>
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Office Approval / Stamp</p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-[10px] text-slate-500 pt-3 border-t border-slate-300">
        <span>Driver Finance System · Riyadh Time (UTC+3)</span>
        <span>Verified Operations Statement</span>
      </div>
    </div>
  );
}
