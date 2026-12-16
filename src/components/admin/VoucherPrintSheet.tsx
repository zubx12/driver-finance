'use client';

import {
  buildVoucherLedger,
  formatLedgerDate,
  formatRangeLabel,
  type RangeRide,
} from '@/lib/data/dailyLedger';
import { riyadhToday } from '@/lib/dates';
import { formatAmount, formatSar } from '@/lib/format';

export function VoucherPrintSheet({
  title,
  start,
  end,
  details,
  rides,
  showDriver = false,
  showVehicle = false,
}: {
  title: string;
  start: string;
  end: string;
  details: { label: string; primary: string; secondary?: string | null }[];
  rides: RangeRide[];
  showDriver?: boolean;
  showVehicle?: boolean;
}) {
  const model = buildVoucherLedger(rides);
  const printedDate = new Date(`${riyadhToday()}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="hidden print:block space-y-4">
      {/* Corporate Navy Letterhead */}
      <div className="bg-navy text-white [print-color-adjust:exact] rounded-t-lg px-5 py-3.5 flex items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-gold [print-color-adjust:exact]">
            Driver Finance · Voucher Statement
          </p>
          <h1 className="text-lg font-bold tracking-tight text-white mt-0.5">{title}</h1>
        </div>
        <div className="text-right text-xs text-white/90">
          <p className="font-semibold">Period: {formatRangeLabel(start, end)}</p>
          <p className="text-[11px] text-white/75 mt-0.5">Printed: {printedDate}</p>
        </div>
      </div>

      {/* Entity Details */}
      <div
        className={`border border-slate-300 grid divide-x divide-slate-200 bg-slate-50 [print-color-adjust:exact] ${
          details.length === 4 ? 'grid-cols-4' : details.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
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

      {/* Summary Strip */}
      <div className="border border-slate-300 grid grid-cols-4 divide-x divide-slate-200 text-center">
        {[
          ['Voucher Count', String(model.totals.count)],
          ['Total Voucher Amount', formatSar(model.totals.total)],
          ['Collected', formatSar(model.totals.collected)],
          ['Outstanding', formatSar(model.totals.outstanding)],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
            <p className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      {/* Per-Payer Breakdown Chips */}
      {model.byPayer.length > 0 && (
        <div className="border border-slate-300 px-3.5 py-2 bg-white flex flex-wrap gap-x-6 gap-y-1 text-[11px]">
          <span className="font-semibold uppercase tracking-wider text-slate-500">By Payer:</span>
          {model.byPayer.map((p) => (
            <span key={p.payer} className="font-semibold text-slate-800 tabular-nums">
              {p.payer}: {formatSar(p.total)}
              {p.outstanding > 0 ? ` (${formatSar(p.outstanding)} unpaid)` : ' (All collected)'}
            </span>
          ))}
        </div>
      )}

      {/* Voucher Rows Table */}
      <table className="w-full text-[11px] border-collapse border border-slate-300">
        <thead>
          <tr className="bg-navy text-white [print-color-adjust:exact]">
            <th className="py-2 px-2 text-left font-semibold w-10">Sr.</th>
            <th className="py-2 px-2 text-left font-semibold whitespace-nowrap">Date</th>
            <th className="py-2 px-2 text-left font-semibold">Payer</th>
            <th className="py-2 px-2 text-left font-semibold">Reference / Route</th>
            {showDriver && <th className="py-2 px-2 text-left font-semibold">Driver</th>}
            {showVehicle && <th className="py-2 px-2 text-left font-semibold">Vehicle</th>}
            <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">Amount</th>
            <th className="py-2 px-2 text-left font-semibold whitespace-nowrap">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 tabular-nums">
          {model.rows.map((r, i) => (
            <tr key={r.id} className={`break-inside-avoid ${i % 2 === 1 ? 'bg-slate-50 [print-color-adjust:exact]' : ''}`}>
              <td className="py-1.5 px-2 text-slate-500">{r.sr}</td>
              <td className="py-1.5 px-2 whitespace-nowrap font-medium">{formatLedgerDate(r.date)}</td>
              <td className="py-1.5 px-2 font-sans font-semibold text-slate-900">{r.payer}</td>
              <td className="py-1.5 px-2 font-sans text-slate-800">{r.reference}</td>
              {showDriver && <td className="py-1.5 px-2 font-sans text-slate-700">{r.driverName ?? '—'}</td>}
              {showVehicle && <td className="py-1.5 px-2 font-sans text-slate-700">{r.vehiclePlate ?? '—'}</td>}
              <td className="py-1.5 px-2 text-right font-semibold text-slate-900">{formatAmount(r.amount)}</td>
              <td className="py-1.5 px-2 font-sans whitespace-nowrap font-semibold">
                {r.status}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-100 [print-color-adjust:exact] border-t-2 border-slate-400 font-bold tabular-nums">
            <td
              className="py-2 px-2"
              colSpan={4 + (showDriver ? 1 : 0) + (showVehicle ? 1 : 0)}
            >
              TOTAL ({model.totals.count} voucher{model.totals.count === 1 ? '' : 's'})
            </td>
            <td className="py-2 px-2 text-right">{formatAmount(model.totals.total)}</td>
            <td className="py-2 px-2 font-sans">Unpaid: {formatSar(model.totals.outstanding)}</td>
          </tr>
        </tfoot>
      </table>

      <div className="flex items-center justify-between text-[10px] text-slate-500 pt-2 border-t border-slate-300">
        <span>Driver Finance System · Riyadh Time (UTC+3)</span>
        <span>Voucher Collection Statement</span>
      </div>
    </div>
  );
}
