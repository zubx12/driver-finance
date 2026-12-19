'use client';

import { useMemo, useState } from 'react';
import { Eye, FileSpreadsheet, Image as ImageIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EntryDetailModal } from '@/components/admin/EntryDetailModal';
import { formatAmount, formatSar } from '@/lib/format';
import {
  buildDailyLedger,
  formatLedgerDate,
  formatRangeLabel,
  hasUploadedReceipt,
  type RangeExpense,
  type RangeRide,
} from '@/lib/data/dailyLedger';

type LedgerFilter = 'all' | 'cash' | 'voucher' | 'expense';

export function DailyBookingsTable({
  rides,
  expenses,
  context,
  start,
  end,
  onOpenReceipt,
  emptyTitle = 'No rides or expenses recorded in this date range',
}: {
  rides: RangeRide[];
  expenses: RangeExpense[];
  context: 'driver' | 'vehicle';
  start: string;
  end: string;
  onOpenReceipt?: (path: string) => void;
  emptyTitle?: string;
}) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [inspectLookup, setInspectLookup] = useState<{ type: 'ride' | 'expense'; id: string } | null>(null);

  const ledger = useMemo(
    () => buildDailyLedger(rides, expenses, context),
    [rides, expenses, context]
  );

  const visibleRows = useMemo(() => {
    if (filter === 'all') return ledger.rows;
    if (filter === 'cash') return ledger.rows.filter((r) => r.kind === 'ride' && r.cashRevenue > 0);
    if (filter === 'voucher') {
      return ledger.rows.filter(
        (r) => r.kind === 'ride' && Object.values(r.vouchersByPayer).some((v) => v > 0)
      );
    }
    return ledger.rows.filter((r) => r.kind === 'expense');
  }, [ledger.rows, filter]);

  const visibleTotals = useMemo(() => {
    const vouchers: Record<string, number> = {};
    for (const col of ledger.payerColumns) vouchers[col] = 0;
    let cash = 0;
    let other = 0;
    let expense = 0;
    for (const row of visibleRows) {
      cash += row.cashRevenue;
      other += row.otherRevenue;
      expense += row.expenseAmount;
      for (const col of ledger.payerColumns) {
        vouchers[col] += row.vouchersByPayer[col] ?? 0;
      }
    }
    const voucherSum = Object.values(vouchers).reduce((s, v) => s + v, 0);
    return {
      cash,
      other,
      vouchers,
      voucherSum,
      expense,
      net: cash + other + voucherSum - expense,
    };
  }, [visibleRows, ledger.payerColumns]);

  const filterCounts = useMemo(() => {
    let cash = 0;
    let voucher = 0;
    let expense = 0;
    for (const r of ledger.rows) {
      if (r.kind === 'expense') expense++;
      else if (r.cashRevenue > 0) cash++;
      else voucher++;
    }
    return { all: ledger.rows.length, cash, voucher, expense };
  }, [ledger.rows]);

  return (
    <Card className="border-line bg-surface overflow-hidden gap-0 py-0 print:border-slate-300 print:rounded-none">
      <CardHeader className="px-5 py-3.5 [.border-b]:pb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line space-y-0 print:hidden">
        <div>
          <CardTitle className="text-base font-bold text-ink flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
            Daily Bookings &amp; Expenses Ledger
          </CardTitle>
          <p className="text-xs text-ink-soft mt-0.5">
            {formatRangeLabel(start, end)} · {rides.length} booking{rides.length === 1 ? '' : 's'} · {expenses.length} expense{expenses.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          {(
            [
              ['all', `All (${filterCounts.all})`],
              ['cash', `Cash (${filterCounts.cash})`],
              ['voucher', `Voucher (${filterCounts.voucher})`],
              ['expense', `Expenses (${filterCounts.expense})`],
            ] as [LedgerFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border ${
                filter === id
                  ? 'bg-navy text-white border-navy'
                  : 'bg-surface text-ink-soft border-line hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {visibleRows.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-ink-soft">
            <p className="font-medium text-ink">{emptyTitle}</p>
            <p className="text-xs mt-1">Select a different date preset or custom range above.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse print:text-[11px]">
              <thead>
                <tr className="bg-navy text-white [print-color-adjust:exact]">
                  <th className="py-3 px-3 text-left font-semibold whitespace-nowrap w-12 print:py-2 print:px-2">Sr.</th>
                  <th className="py-3 px-3 text-left font-semibold whitespace-nowrap print:py-2 print:px-2">Date</th>
                  <th className="py-3 px-3 text-left font-semibold min-w-[200px] print:min-w-0 print:py-2 print:px-2">Description</th>
                  <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">Cash Revenue</th>
                  {ledger.payerColumns.map((payer) => (
                    <th key={payer} className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">
                      {payer} Voucher
                    </th>
                  ))}
                  {ledger.hasOtherRevenue && (
                    <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">Card / Transfer</th>
                  )}
                  <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">Expense Amount</th>
                  <th className="py-3 px-3 text-left font-semibold whitespace-nowrap print:py-2 print:px-2">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums print:divide-slate-200">
                {visibleRows.map((row, idx) => (
                  <tr
                    key={`${row.kind}-${row.id}`}
                    className={`break-inside-avoid ${
                      row.kind === 'expense'
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 print:bg-rose-50/40'
                        : idx % 2 === 1
                          ? 'bg-zinc-50/60 dark:bg-zinc-900/30 print:bg-slate-50/70'
                          : 'bg-surface'
                    }`}
                  >
                    <td className="py-2.5 px-3 text-ink-soft font-medium print:py-1.5 print:px-2">{row.sr}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium text-ink print:py-1.5 print:px-2">
                      {formatLedgerDate(row.date)}
                    </td>
                    <td className="py-2.5 px-3 font-sans print:py-1.5 print:px-2">
                      <p className="font-semibold text-ink">{row.description}</p>
                      {row.subtitle && (
                        <p className="text-[11px] text-ink-soft">{row.subtitle}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 dark:text-emerald-400 print:py-1.5 print:px-2">
                      {row.cashRevenue > 0 ? formatAmount(row.cashRevenue) : '—'}
                    </td>
                    {ledger.payerColumns.map((payer) => {
                      const val = row.vouchersByPayer[payer] ?? 0;
                      return (
                        <td
                          key={payer}
                          className="py-2.5 px-3 text-right font-semibold text-navy dark:text-gold print:py-1.5 print:px-2"
                        >
                          {val > 0 ? formatAmount(val) : '—'}
                        </td>
                      );
                    })}
                    {ledger.hasOtherRevenue && (
                      <td className="py-2.5 px-3 text-right font-semibold text-ink print:py-1.5 print:px-2">
                        {row.otherRevenue > 0 ? formatAmount(row.otherRevenue) : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-semibold text-rose-700 dark:text-rose-400 print:py-1.5 print:px-2">
                      {row.expenseAmount > 0 ? formatAmount(row.expenseAmount) : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-sans whitespace-nowrap print:py-1.5 print:px-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            row.paymentStatus === 'Outstanding'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : row.kind === 'expense'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {row.remarks}
                        </span>
                        {hasUploadedReceipt(row.receiptImageUrl) && onOpenReceipt && (
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(row.receiptImageUrl!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-line text-[11px] font-semibold text-navy dark:text-gold hover:bg-zinc-100 dark:hover:bg-zinc-800 print:hidden"
                            title="View receipt photo"
                          >
                            <ImageIcon className="h-3 w-3" />
                            Receipt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setInspectLookup({
                              type: row.kind,
                              id: row.id,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-line text-[11px] font-semibold text-ink-soft hover:text-navy dark:hover:text-gold hover:bg-zinc-100 dark:hover:bg-zinc-800 print:hidden cursor-pointer"
                          title="Inspect full entry details"
                        >
                          <Eye className="h-3 w-3" />
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-navy/5 dark:bg-slate-900/80 border-t-2 border-navy/20 font-bold tabular-nums">
                  <td className="py-3 px-3 text-ink" colSpan={3}>
                    TOTALS ({visibleRows.length} {visibleRows.length === 1 ? 'entry' : 'entries'})
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-700 dark:text-emerald-400">
                    {formatAmount(visibleTotals.cash)}
                  </td>
                  {ledger.payerColumns.map((payer) => (
                    <td key={payer} className="py-3 px-3 text-right text-navy dark:text-gold">
                      {formatAmount(visibleTotals.vouchers[payer] ?? 0)}
                    </td>
                  ))}
                  {ledger.hasOtherRevenue && (
                    <td className="py-3 px-3 text-right text-ink">
                      {formatAmount(visibleTotals.other)}
                    </td>
                  )}
                  <td className="py-3 px-3 text-right text-rose-700 dark:text-rose-400">
                    {formatAmount(visibleTotals.expense)}
                  </td>
                  <td className="py-3 px-3 font-sans text-xs font-bold text-ink whitespace-nowrap">
                    Net: {formatSar(visibleTotals.net)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
      <EntryDetailModal
        lookup={inspectLookup}
        onClose={() => setInspectLookup(null)}
        onOpenReceipt={
          onOpenReceipt
            ? (path) => {
                setInspectLookup(null);
                onOpenReceipt(path);
              }
            : undefined
        }
      />
    </Card>
  );
}
