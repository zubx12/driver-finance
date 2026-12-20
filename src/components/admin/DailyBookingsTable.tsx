'use client';

import { useMemo, useState } from 'react';
import { Eye, FileSpreadsheet, Image as ImageIcon, User } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EntryDetailModal } from '@/components/admin/EntryDetailModal';
import { formatAmount, formatSar } from '@/lib/format';
import {
  applyLedgerPrintConfig,
  buildDailyLedger,
  formatLedgerDate,
  formatRangeLabel,
  groupRangeEntriesByDriver,
  hasUploadedReceipt,
  type DailyLedgerModel,
  type DailyLedgerRow,
  type LedgerPrintConfig,
  type RangeExpense,
  type RangeRide,
} from '@/lib/data/dailyLedger';

type LedgerFilter = 'all' | 'cash' | 'voucher' | 'expense';

function filterRowsByType(rows: DailyLedgerRow[], filter: LedgerFilter): DailyLedgerRow[] {
  if (filter === 'all') return rows;
  if (filter === 'cash') return rows.filter((r) => r.kind === 'ride' && r.cashRevenue > 0);
  if (filter === 'voucher') {
    return rows.filter(
      (r) => r.kind === 'ride' && Object.values(r.vouchersByPayer).some((v) => v > 0)
    );
  }
  return rows.filter((r) => r.kind === 'expense');
}

function LedgerTableBlock({
  ledger,
  rows,
  showCashCol,
  showVouchersCol,
  showExpensesCol,
  showSubtitles,
  showRemarks,
  onOpenReceipt,
  onInspect,
}: {
  ledger: DailyLedgerModel;
  rows: DailyLedgerRow[];
  showCashCol: boolean;
  showVouchersCol: boolean;
  showExpensesCol: boolean;
  showSubtitles: boolean;
  showRemarks: boolean;
  onOpenReceipt?: (path: string) => void;
  onInspect: (lookup: { type: 'ride' | 'expense'; id: string }) => void;
}) {
  const totals = useMemo(() => {
    const vouchers: Record<string, number> = {};
    for (const col of ledger.payerColumns) vouchers[col] = 0;
    let cash = 0;
    let other = 0;
    let expense = 0;
    for (const row of rows) {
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
  }, [rows, ledger.payerColumns]);

  const payerCols = showVouchersCol ? ledger.payerColumns : [];

  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full text-xs sm:text-sm border-collapse print:text-[11px]">
        <thead>
          <tr className="bg-navy text-white [print-color-adjust:exact]">
            <th className="py-3 px-3 text-left font-semibold whitespace-nowrap w-12 print:py-2 print:px-2">
              Sr.
            </th>
            <th className="py-3 px-3 text-left font-semibold whitespace-nowrap print:py-2 print:px-2">
              Date
            </th>
            <th className="py-3 px-3 text-left font-semibold min-w-[180px] print:min-w-0 print:py-2 print:px-2">
              Description
            </th>
            {showCashCol && (
              <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">
                Cash Revenue
              </th>
            )}
            {payerCols.map((payer) => (
              <th
                key={payer}
                className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2"
              >
                {payer} (V)
              </th>
            ))}
            {showCashCol && ledger.hasOtherRevenue && (
              <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">
                Card / Transfer
              </th>
            )}
            {showExpensesCol && (
              <th className="py-3 px-3 text-right font-semibold whitespace-nowrap print:py-2 print:px-2">
                Expense Amount
              </th>
            )}
            {showRemarks && (
              <th className="py-3 px-3 text-left font-semibold whitespace-nowrap print:py-2 print:px-2">
                Remarks
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line tabular-nums print:divide-slate-200">
          {rows.map((row, idx) => (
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
              <td className="py-2.5 px-3 text-ink-soft font-medium print:py-1.5 print:px-2">
                {idx + 1}
              </td>
              <td className="py-2.5 px-3 whitespace-nowrap font-medium text-ink print:py-1.5 print:px-2">
                {formatLedgerDate(row.date)}
              </td>
              <td className="py-2.5 px-3 font-sans print:py-1.5 print:px-2">
                <p className="font-semibold text-ink">{row.description}</p>
                {showSubtitles && row.subtitle && (
                  <p className="text-[11px] text-ink-soft">{row.subtitle}</p>
                )}
                {row.adminEditedAt && (() => {
                  const voucherTotal = Object.values(row.vouchersByPayer).reduce((s, n) => s + n, 0);
                  const currentAmt = row.kind === 'expense'
                    ? row.expenseAmount
                    : row.cashRevenue + row.otherRevenue + voucherTotal;
                  const amountChanged =
                    row.originalAmount != null && Number(row.originalAmount) !== Number(currentAmt);
                  return (
                    <span
                      className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 [print-color-adjust:exact]"
                      title={row.adminEditReason ?? undefined}
                    >
                      Edited by Admin{amountChanged ? ` · Was ${formatAmount(row.originalAmount!)}` : ''}
                    </span>
                  );
                })()}
              </td>
              {showCashCol && (
                <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 dark:text-emerald-400 print:py-1.5 print:px-2">
                  {row.cashRevenue > 0 ? formatAmount(row.cashRevenue) : '—'}
                </td>
              )}
              {payerCols.map((payer) => {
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
              {showCashCol && ledger.hasOtherRevenue && (
                <td className="py-2.5 px-3 text-right font-semibold text-ink print:py-1.5 print:px-2">
                  {row.otherRevenue > 0 ? formatAmount(row.otherRevenue) : '—'}
                </td>
              )}
              {showExpensesCol && (
                <td className="py-2.5 px-3 text-right font-semibold text-rose-700 dark:text-rose-400 print:py-1.5 print:px-2">
                  {row.expenseAmount > 0 ? formatAmount(row.expenseAmount) : '—'}
                </td>
              )}
              {showRemarks && (
                <td className="py-2.5 px-3 font-sans whitespace-nowrap print:py-1.5 print:px-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold [print-color-adjust:exact] ${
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
                      onClick={() => onInspect({ type: row.kind, id: row.id })}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-line text-[11px] font-semibold text-ink-soft hover:text-navy dark:hover:text-gold hover:bg-zinc-100 dark:hover:bg-zinc-800 print:hidden cursor-pointer"
                      title="Inspect full entry details"
                    >
                      <Eye className="h-3 w-3" />
                      Details
                    </button>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-navy/5 dark:bg-slate-900/80 border-t-2 border-navy/20 font-bold tabular-nums [print-color-adjust:exact]">
            <td className="py-3 px-3 text-ink" colSpan={3}>
              TOTALS ({rows.length} {rows.length === 1 ? 'entry' : 'entries'})
            </td>
            {showCashCol && (
              <td className="py-3 px-3 text-right text-emerald-700 dark:text-emerald-400">
                {formatAmount(totals.cash)}
              </td>
            )}
            {payerCols.map((payer) => (
              <td key={payer} className="py-3 px-3 text-right text-navy dark:text-gold">
                {formatAmount(totals.vouchers[payer] ?? 0)}
              </td>
            ))}
            {showCashCol && ledger.hasOtherRevenue && (
              <td className="py-3 px-3 text-right text-ink">{formatAmount(totals.other)}</td>
            )}
            {showExpensesCol && (
              <td className="py-3 px-3 text-right text-rose-700 dark:text-rose-400">
                {formatAmount(totals.expense)}
              </td>
            )}
            {showRemarks && (
              <td className="py-3 px-3 font-sans text-xs font-bold text-ink whitespace-nowrap">
                Net: {formatSar(totals.net)}
              </td>
            )}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function DailyBookingsTable({
  rides,
  expenses,
  context,
  start,
  end,
  printConfig,
  onOpenReceipt,
  onUpdated,
  emptyTitle = 'No rides or expenses recorded in this date range',
}: {
  rides: RangeRide[];
  expenses: RangeExpense[];
  context: 'driver' | 'vehicle';
  start: string;
  end: string;
  printConfig?: LedgerPrintConfig | null;
  onOpenReceipt?: (path: string) => void;
  onUpdated?: () => void;
  emptyTitle?: string;
}) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [splitByDriverScreen, setSplitByDriverScreen] = useState(true);
  const [inspectLookup, setInspectLookup] = useState<{ type: 'ride' | 'expense'; id: string } | null>(null);

  const effectiveEntries = useMemo(() => {
    if (!printConfig) return { rides, expenses };
    const applied = applyLedgerPrintConfig(rides, expenses, printConfig);
    return { rides: applied.rides, expenses: applied.expenses };
  }, [rides, expenses, printConfig]);

  const driverSegments = useMemo(
    () =>
      context === 'vehicle'
        ? groupRangeEntriesByDriver(effectiveEntries.rides, effectiveEntries.expenses)
        : [],
    [context, effectiveEntries.rides, effectiveEntries.expenses]
  );

  const hasMultipleDrivers = context === 'vehicle' && driverSegments.length > 1;
  const shouldSplitByDriver =
    hasMultipleDrivers && (printConfig ? printConfig.splitByDriver : splitByDriverScreen);

  const unifiedLedger = useMemo(
    () =>
      buildDailyLedger(effectiveEntries.rides, effectiveEntries.expenses, context, {
        omitDriverSubtitle: true,
        shortVoucherLabels: true,
      }),
    [effectiveEntries.rides, effectiveEntries.expenses, context]
  );

  const visibleUnifiedRows = useMemo(
    () => filterRowsByType(unifiedLedger.rows, filter),
    [unifiedLedger.rows, filter]
  );

  const splitBlocks = useMemo(() => {
    if (!shouldSplitByDriver) return [];
    return driverSegments.map((seg) => {
      const segLedger = buildDailyLedger(seg.rides, seg.expenses, 'driver', {
        omitDriverSubtitle: true,
        shortVoucherLabels: true,
      });
      const rows = filterRowsByType(segLedger.rows, filter);
      return { seg, ledger: segLedger, rows };
    });
  }, [shouldSplitByDriver, driverSegments, filter]);

  const filterCounts = useMemo(() => {
    let cash = 0;
    let voucher = 0;
    let expense = 0;
    for (const r of unifiedLedger.rows) {
      if (r.kind === 'expense') expense++;
      else if (r.cashRevenue > 0) cash++;
      else voucher++;
    }
    return { all: unifiedLedger.rows.length, cash, voucher, expense };
  }, [unifiedLedger.rows]);

  const showCashCol = printConfig ? printConfig.includeCash : true;
  const showVouchersCol = printConfig ? printConfig.includeVouchers : true;
  const showExpensesCol = printConfig ? printConfig.includeExpenses : true;
  const showSubtitles = printConfig ? printConfig.showSubtitles : true;
  const showRemarks = printConfig ? printConfig.showRemarks : true;

  const singleDriverHeaderLabel =
    context === 'vehicle' && driverSegments.length === 1
      ? `${driverSegments[0].driverName}${driverSegments[0].driverCode ? ` (${driverSegments[0].driverCode})` : ''}`
      : null;

  return (
    <Card className="border-line bg-surface overflow-hidden gap-0 py-0 print:border-slate-300 print:rounded-none">
      <CardHeader className="px-5 py-3.5 [.border-b]:pb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line space-y-0 print:hidden">
        <div>
          <CardTitle className="text-base font-bold text-ink flex flex-wrap items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
            Daily Bookings &amp; Expenses Ledger
            {singleDriverHeaderLabel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-navy/10 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-navy dark:text-gold">
                <User className="h-3 w-3" />
                {singleDriverHeaderLabel}
              </span>
            )}
          </CardTitle>
          <p className="text-xs text-ink-soft mt-0.5">
            {formatRangeLabel(start, end)} · {effectiveEntries.rides.length} booking
            {effectiveEntries.rides.length === 1 ? '' : 's'} · {effectiveEntries.expenses.length} expense
            {effectiveEntries.expenses.length === 1 ? '' : 's'}
            {hasMultipleDrivers && (
              <span className="ml-2 font-semibold text-navy dark:text-gold">
                · {driverSegments.length} drivers in period
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {hasMultipleDrivers && (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-canvas text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={splitByDriverScreen}
                onChange={(e) => setSplitByDriverScreen(e.target.checked)}
                className="h-3.5 w-3.5 accent-navy"
              />
              Separate by Driver
            </label>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All (${filterCounts.all})`],
                ['cash', `Cash (${filterCounts.cash})`],
                ['voucher', `V (${filterCounts.voucher})`],
                ['expense', `Expenses (${filterCounts.expense})`],
              ] as [LedgerFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  filter === id
                    ? 'bg-navy text-white border-navy'
                    : 'bg-surface text-ink-soft border-line hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {visibleUnifiedRows.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-ink-soft">
            <p className="font-medium text-ink">{emptyTitle}</p>
            <p className="text-xs mt-1">Select a different date preset, driver, or filter above.</p>
          </div>
        ) : shouldSplitByDriver ? (
          <div className="divide-y-2 divide-navy/20 print:divide-slate-400">
            {splitBlocks.map(({ seg, ledger, rows }, idx) =>
              rows.length === 0 ? null : (
                <div key={seg.key} className="space-y-0">
                  <div className="px-4 py-2.5 bg-slate-100 dark:bg-zinc-900/70 border-b border-line flex flex-wrap items-center justify-between gap-2 [print-color-adjust:exact]">
                    <div className="flex items-center gap-2 text-xs font-bold text-navy dark:text-gold">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-navy text-white text-[10px]">
                        {idx + 1}
                      </span>
                      <span>
                        {seg.driverName}
                        {seg.driverCode ? ` (${seg.driverCode})` : ''}
                      </span>
                      <span className="font-medium text-ink-soft">
                        · {formatRangeLabel(seg.from, seg.to)}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-ink tabular-nums">
                      Cash {formatSar(ledger.totals.cashRevenue)} · V {formatSar(ledger.totals.voucherTotal)} · Exp {formatSar(ledger.totals.expenseAmount)} · Net {formatSar(ledger.totals.netRevenue)}
                    </span>
                  </div>
                  <LedgerTableBlock
                    ledger={ledger}
                    rows={rows}
                    showCashCol={showCashCol}
                    showVouchersCol={showVouchersCol}
                    showExpensesCol={showExpensesCol}
                    showSubtitles={showSubtitles}
                    showRemarks={showRemarks}
                    onOpenReceipt={onOpenReceipt}
                    onInspect={setInspectLookup}
                  />
                </div>
              )
            )}
            {/* Combined Grand Totals strip */}
            <div className="px-4 py-3 bg-navy text-white [print-color-adjust:exact] flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
              <span>
                VEHICLE GRAND TOTAL ({visibleUnifiedRows.length}{' '}
                {visibleUnifiedRows.length === 1 ? 'entry' : 'entries'} across {driverSegments.length} drivers)
              </span>
              <span>
                Cash {formatSar(unifiedLedger.totals.cashRevenue)} · V {formatSar(unifiedLedger.totals.voucherTotal)} · Exp {formatSar(unifiedLedger.totals.expenseAmount)} · Net {formatSar(unifiedLedger.totals.netRevenue)}
              </span>
            </div>
          </div>
        ) : (
          <LedgerTableBlock
            ledger={unifiedLedger}
            rows={visibleUnifiedRows}
            showCashCol={showCashCol}
            showVouchersCol={showVouchersCol}
            showExpensesCol={showExpensesCol}
            showSubtitles={showSubtitles}
            showRemarks={showRemarks}
            onOpenReceipt={onOpenReceipt}
            onInspect={setInspectLookup}
          />
        )}
      </CardContent>

      <EntryDetailModal
        lookup={inspectLookup}
        onClose={() => setInspectLookup(null)}
        onSaved={onUpdated}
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
