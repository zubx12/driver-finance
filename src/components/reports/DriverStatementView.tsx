'use client';

import type { DriverStatement } from '@/lib/data/reports';
import { monthLabel } from '@/lib/data/settlements';
import { SettlementBreakdown, balanceWords } from '@/components/SettlementBreakdown';
import type { EntryDetailData } from '@/components/admin/EntryDetailModal';
import { formatSar } from '@/lib/format';
import {
  EditedByAdminTag,
  ReportSection,
  ReportSignatureFooter,
  ReportTable,
  money,
} from './ReportTable';

const HANDOVER_STATUS = {
  submitted: 'Waiting for the office',
  confirmed: 'Confirmed',
  disputed: 'Disputed',
} as const;

export interface DriverStatementPrintSections {
  summaryCards: boolean;
  settlement: boolean;
  cashRides: boolean;
  vouchersCollected: boolean;
  expensesPaid: boolean;
  handovers: boolean;
  hideEmptySections: boolean;
  showSignatureBlock: boolean;
}

export const DEFAULT_DRIVER_PRINT_SECTIONS: DriverStatementPrintSections = {
  summaryCards: true,
  settlement: true,
  cashRides: true,
  vouchersCollected: true,
  expensesPaid: true,
  handovers: true,
  hideEmptySections: true,
  showSignatureBlock: false,
};

/** Driver statement: the monthly settlement with color-coded summary & itemized tables. */
export function DriverStatementView({
  st,
  driverName,
  who,
  sections = DEFAULT_DRIVER_PRINT_SECTIONS,
  paymentFilter = 'all',
  searchQuery = '',
  onReceipt,
  onInspectEntry,
}: {
  st: DriverStatement;
  driverName: string;
  who: 'office' | 'driver';
  sections?: DriverStatementPrintSections;
  paymentFilter?: 'all' | 'Cash' | 'Voucher';
  searchQuery?: string;
  onReceipt?: (path: string) => void;
  onInspectEntry?: (entry: EntryDetailData) => void;
}) {
  const s = st.settlement;
  const q = searchQuery.trim().toLowerCase();
  const sum = (xs: { amount: number }[]) => money(xs.reduce((t, x) => t + Number(x.amount), 0));
  const liveEstPay = Number(st.live_estimated_pay ?? 0);
  const isLiveEstimate = s.status === 'open' && Number(s.driver_pay) === 0 && liveEstPay > 0;
  const effectiveDriverPay = isLiveEstimate ? liveEstPay : Number(s.driver_pay);
  const closingVal =
    s.status === 'closed'
      ? (s.carried_forward ?? 0)
      : isLiveEstimate
        ? Math.round((Number(s.closing_balance) - effectiveDriverPay) * 100) / 100
        : s.closing_balance;
  const hideEmpty = sections.hideEmptySections;

  const filteredCashRides = st.cash_rides.filter((r) => {
    if (paymentFilter === 'Voucher') return false;
    if (!q) return true;
    return [r.route, r.notes, r.vehicle].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
  });

  const filteredVouchersCollected = st.vouchers_collected.filter((v) => {
    if (paymentFilter === 'Cash') return false;
    if (!q) return true;
    return [v.payer, v.reference, v.route, v.notes, v.vehicle]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const filteredExpensesPaid = st.expenses_paid.filter((e) => {
    if (!q) return true;
    return [e.category, e.description, e.vehicle, e.from]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const hasSubFilter = Boolean(paymentFilter !== 'all' || q);
  const shownCashTotal = hasSubFilter
    ? filteredCashRides.reduce((t, r) => t + Number(r.amount), 0)
    : s.cash_collected;
  const shownVoucherTotal = hasSubFilter
    ? filteredVouchersCollected.reduce((t, v) => t + Number(v.amount), 0)
    : s.vouchers_collected;
  const shownExpenseTotal = hasSubFilter
    ? filteredExpensesPaid.reduce((t, e) => t + Number(e.amount), 0)
    : s.expenses_paid;

  return (
    <article className="space-y-6 text-zinc-900 dark:text-zinc-100 print:text-black">
      {/* Executive Color Letterhead */}
      <header className="rounded-xl border border-navy/20 overflow-hidden [print-color-adjust:exact]">
        <div className="bg-navy text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-gold">
              {s.period_start.slice(0, 7) === s.period_end.slice(0, 7) &&
              s.period_start.endsWith('-01') &&
              Number(s.period_end.slice(8)) >= 28
                ? `${who === 'driver' ? 'Your Statement' : 'Driver Statement'} · ${monthLabel(s.period_start.slice(0, 7))}`
                : `${who === 'driver' ? 'Your Custom Statement' : 'Custom Statement'} · ${s.period_start} to ${s.period_end}`}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight mt-0.5">{driverName}</h1>
          </div>
          <div className="text-right">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                s.status === 'closed'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
              }`}
            >
              {s.status === 'closed' ? 'SETTLED' : 'OPEN'}
            </span>
            <p className="text-[11px] text-white/80 mt-1">
              {s.period_start} to {s.period_end}
            </p>
          </div>
        </div>
        {(st.assignments.length > 0 || (st.employment ?? []).length > 0) && (
          <div className="bg-slate-50 dark:bg-zinc-900/70 px-5 py-2.5 border-t border-line flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-zinc-600 dark:text-zinc-300">
            {st.assignments.length > 0 && (
              <span>
                <strong className="text-ink">Vehicles:</strong>{' '}
                {st.assignments
                  .map((a) => `${a.vehicle} (${a.from} ${a.to ? `to ${a.to}` : 'onward'})`)
                  .join(' · ')}
              </span>
            )}
            {(st.employment ?? []).map((e) => (
              <span key={e.joined_on}>
                Joined {e.joined_on}
                {e.last_working_day && ` · last working day ${e.last_working_day}`}
                {e.left_on && ` · left ${e.left_on}`}
                {e.leave_reason && ` (${e.leave_reason})`}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* Color-Coded Summary Cards */}
      {sections.summaryCards && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 [print-color-adjust:exact]">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/40 dark:bg-emerald-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {who === 'driver' ? 'Cash You Collected' : 'Cash Collected'}
            </p>
            <p className="text-base font-bold text-emerald-900 dark:text-emerald-200 tabular-nums mt-0.5">
              {formatSar(shownCashTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              {who === 'driver' ? 'V You Collected' : 'V Collected'}
            </p>
            <p className="text-base font-bold text-amber-900 dark:text-amber-200 tabular-nums mt-0.5">
              {formatSar(shownVoucherTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 dark:border-rose-900/40 dark:bg-rose-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              {who === 'driver' ? 'Expenses Paid by You' : 'Expenses Paid'}
            </p>
            <p className="text-base font-bold text-rose-900 dark:text-rose-200 tabular-nums mt-0.5">
              {formatSar(shownExpenseTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-navy/20 bg-navy/5 dark:border-slate-700 dark:bg-slate-900/50 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-navy dark:text-gold">
              {who === 'driver'
                ? isLiveEstimate
                  ? 'Your Pay (Live)'
                  : 'Your Pay'
                : isLiveEstimate
                  ? 'Driver Pay (Live)'
                  : 'Driver Pay'}
            </p>
            <p className="text-base font-bold text-ink tabular-nums mt-0.5">
              {formatSar(effectiveDriverPay)}
            </p>
          </div>
          <div
            className={`col-span-2 sm:col-span-1 rounded-xl border px-3.5 py-2.5 ${
              Number(closingVal) === 0
                ? 'border-emerald-300 bg-emerald-100/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                : Number(closingVal) > 0
                  ? 'border-amber-300 bg-amber-100/70 dark:border-amber-800 dark:bg-amber-950/30'
                  : 'border-navy/30 bg-navy/10 dark:border-slate-700 dark:bg-slate-900/60'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
              {Number(closingVal) === 0
                ? 'Balance'
                : Number(closingVal) > 0
                  ? who === 'driver'
                    ? 'You Owe'
                    : 'Driver Owes'
                  : who === 'driver'
                    ? 'Office Owes You'
                    : 'Office Owes'}
            </p>
            <p className="text-base font-bold text-ink tabular-nums mt-0.5">
              {formatSar(Math.abs(Number(closingVal)))}
            </p>
          </div>
        </div>
      )}

      {sections.settlement && (
        <ReportSection title="Settlement Breakdown" accent="navy">
          <div className="max-w-md space-y-2">
            <SettlementBreakdown s={s} liveEstimatedPay={liveEstPay} who={who} />
            <p className="text-sm font-semibold">
              {balanceWords(closingVal, who)}
              {s.status === 'closed' && (s.carried_forward ?? 0) !== 0
                ? ' (carried to next month)'
                : ''}
            </p>
          </div>
        </ReportSection>
      )}

      {sections.cashRides && (!hideEmpty || filteredCashRides.length > 0) && (
        <ReportSection
          title="Cash Rides"
          accent="emerald"
          note={`${filteredCashRides.length} rides · ${formatSar(filteredCashRides.reduce((t, r) => t + Number(r.amount), 0))}`}
        >
          <ReportTable
            rows={filteredCashRides}
            empty="No cash rides."
            columns={[
              { label: 'Date', cell: (r) => r.date },
              { label: 'Vehicle', cell: (r) => r.vehicle ?? '' },
              {
                label: 'Route & Notes',
                cell: (r) => (
                  <>
                    <span>{r.route || '—'}</span>
                    {r.notes && (
                      <span className="block text-zinc-500 print:text-zinc-700">{r.notes}</span>
                    )}
                    <EditedByAdminTag
                      editedAt={r.admin_edited_at}
                      originalAmount={r.original_amount}
                      currentAmount={r.amount}
                      reason={r.admin_edit_reason}
                      label={who === 'driver' ? 'Adjusted by Office' : 'Edited by Admin'}
                    />
                  </>
                ),
              },
              { label: 'Amount', num: true, cell: (r) => money(r.amount) },
              ...(onInspectEntry
                ? [
                    {
                      label: 'Details',
                      cell: (r: DriverStatement['cash_rides'][number]) =>
                        r.id ? (
                          <button
                            type="button"
                            className="text-navy dark:text-gold underline print:hidden cursor-pointer"
                            onClick={() =>
                              onInspectEntry({
                                kind: 'ride',
                                id: r.id!,
                                date: r.date,
                                createdAt: r.created_at ?? null,
                                amount: Number(r.amount),
                                driverName,
                                vehicleLabel: r.vehicle,
                                paymentMethod: 'Cash',
                                paymentStatus: 'Received',
                                route: r.route ?? null,
                                notes: r.notes ?? null,
                                originalAmount: r.original_amount ?? null,
                                adminEditedAt: r.admin_edited_at ?? null,
                                adminEditReason: r.admin_edit_reason ?? null,
                              })
                            }
                          >
                            View
                          </button>
                        ) : (
                          ''
                        ),
                    },
                  ]
                : []),
            ]}
            footer={['Total', '', '', sum(filteredCashRides), ...(onInspectEntry ? [''] : [])]}
          />
        </ReportSection>
      )}

      {sections.vouchersCollected && (!hideEmpty || filteredVouchersCollected.length > 0) && (
        <ReportSection
          title="V (Vouchers) Collected in Cash"
          accent="amber"
          note={`${filteredVouchersCollected.length} vouchers · ${formatSar(filteredVouchersCollected.reduce((t, v) => t + Number(v.amount), 0))}`}
        >
          <ReportTable
            rows={filteredVouchersCollected}
            empty="No V (vouchers) collected."
            columns={[
              { label: 'Collected on', cell: (v) => v.collected_on },
              { label: 'Ride date', cell: (v) => v.ride_date },
              {
                label: 'Payer',
                cell: (v) => (
                  <>
                    <span>{v.payer ?? ''}</span>
                    <EditedByAdminTag
                      editedAt={v.admin_edited_at}
                      originalAmount={v.original_amount}
                      currentAmount={v.amount}
                      reason={v.admin_edit_reason}
                      label={who === 'driver' ? 'Adjusted by Office' : 'Edited by Admin'}
                    />
                  </>
                ),
              },
              { label: 'Route', cell: (v) => v.route ?? '—' },
              { label: 'Ref', cell: (v) => v.reference ?? '' },
              { label: 'Amount', num: true, cell: (v) => money(v.amount) },
              ...(onInspectEntry
                ? [
                    {
                      label: 'Details',
                      cell: (v: DriverStatement['vouchers_collected'][number]) =>
                        v.id ? (
                          <button
                            type="button"
                            className="text-navy dark:text-gold underline print:hidden cursor-pointer"
                            onClick={() =>
                              onInspectEntry({
                                kind: 'ride',
                                id: v.id!,
                                date: v.ride_date,
                                amount: Number(v.amount),
                                driverName,
                                vehicleLabel: v.vehicle,
                                paymentMethod: 'Voucher',
                                paymentStatus: 'Collected',
                                payerName: v.payer,
                                reference: v.reference,
                                route: v.route ?? null,
                                notes: v.notes ?? null,
                                originalAmount: v.original_amount ?? null,
                                adminEditedAt: v.admin_edited_at ?? null,
                                adminEditReason: v.admin_edit_reason ?? null,
                              })
                            }
                          >
                            View
                          </button>
                        ) : (
                          ''
                        ),
                    },
                  ]
                : []),
            ]}
            footer={[
              'Total',
              '',
              '',
              '',
              '',
              sum(filteredVouchersCollected),
              ...(onInspectEntry ? [''] : []),
            ]}
          />
        </ReportSection>
      )}

      {sections.expensesPaid && (!hideEmpty || filteredExpensesPaid.length > 0) && (
        <ReportSection
          title={who === 'driver' ? 'Expenses Paid by You' : 'Expenses Paid by Driver'}
          accent="rose"
          note={`${formatSar(filteredExpensesPaid.reduce((t, e) => t + Number(e.amount), 0))}`}
        >
          <ReportTable
            rows={filteredExpensesPaid}
            empty={who === 'driver' ? 'No expenses paid by you.' : 'No expenses paid by the driver.'}
            columns={[
              { label: 'Date', cell: (e) => e.date },
              {
                label: 'Category',
                cell: (e) => (
                  <>
                    {e.category}
                    {e.description && (
                      <span className="block text-zinc-500 print:text-zinc-700">{e.description}</span>
                    )}
                    <EditedByAdminTag
                      editedAt={e.admin_edited_at}
                      originalAmount={e.original_amount}
                      currentAmount={e.amount}
                      reason={e.admin_edit_reason}
                      label={who === 'driver' ? 'Adjusted by Office' : 'Edited by Admin'}
                    />
                  </>
                ),
              },
              { label: 'Vehicle', cell: (e) => e.vehicle ?? '' },
              { label: 'Paid from', cell: (e) => e.from },
              { label: 'Amount', num: true, cell: (e) => money(e.amount) },
              ...(onReceipt || onInspectEntry
                ? [
                    {
                      label: 'Actions',
                      cell: (e: DriverStatement['expenses_paid'][number]) => (
                        <span className="inline-flex items-center gap-2 print:hidden">
                          {onInspectEntry && e.id && (
                            <button
                              type="button"
                              className="text-navy dark:text-gold underline cursor-pointer"
                              onClick={() =>
                                onInspectEntry({
                                  kind: 'expense',
                                  id: e.id!,
                                  date: e.date,
                                  createdAt: e.created_at ?? null,
                                  amount: Number(e.amount),
                                  driverName,
                                  vehicleLabel: e.vehicle,
                                  category: e.category,
                                  description: e.description,
                                  allocation: e.allocation ?? null,
                                  paymentMethod: e.payment_method ?? e.from,
                                  paidBy: 'driver',
                                  receiptUrl: e.receipt ?? null,
                                  originalAmount: e.original_amount ?? null,
                                  adminEditedAt: e.admin_edited_at ?? null,
                                  adminEditReason: e.admin_edit_reason ?? null,
                                })
                              }
                            >
                              Details
                            </button>
                          )}
                          {onReceipt && e.receipt && !e.receipt.endsWith('/admin-entry') && (
                            <button
                              type="button"
                              className="text-navy dark:text-gold underline cursor-pointer"
                              onClick={() => onReceipt(e.receipt!)}
                            >
                              Receipt
                            </button>
                          )}
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
            footer={[
              'Total',
              '',
              '',
              '',
              sum(filteredExpensesPaid),
              ...(onReceipt || onInspectEntry ? [''] : []),
            ]}
          />
        </ReportSection>
      )}

      {sections.handovers && (!hideEmpty || st.handovers.length > 0) && (
        <ReportSection
          title={who === 'driver' ? 'Cash You Gave Office' : 'Cash Handovers'}
          accent="navy"
          note={
            who === 'driver'
              ? 'Only confirmed cash handovers count.'
              : 'Only confirmed handovers count in the settlement.'
          }
        >
          <ReportTable
            rows={st.handovers}
            empty="No handovers."
            columns={[
              { label: 'Date', cell: (h) => h.date },
              {
                label: 'Method',
                cell: (h) =>
                  (h.method === 'bank_transfer' ? 'Bank transfer' : 'Cash') +
                  (h.reference ? `, ref ${h.reference}` : ''),
              },
              {
                label: 'Status',
                cell: (h) => (
                  <>
                    {HANDOVER_STATUS[h.status] ?? h.status}
                    {h.admin_note && (
                      <span className="block text-zinc-500 print:text-zinc-700">{h.admin_note}</span>
                    )}
                  </>
                ),
              },
              { label: 'Amount', num: true, cell: (h) => money(h.amount) },
            ]}
          />
        </ReportSection>
      )}

      {(st.payouts ?? []).length > 0 && (
        <ReportSection
          title={who === 'driver' ? 'Money Paid to You' : 'Payouts Paid to Driver'}
          accent="emerald"
          note={`${(st.payouts ?? []).length} payout(s) · ${formatSar((st.payouts ?? []).reduce((t, p) => t + Number(p.amount), 0))}`}
        >
          <ReportTable
            rows={st.payouts ?? []}
            empty="No payouts."
            columns={[
              { label: 'Date', cell: (p) => p.date },
              { label: 'Type', cell: (p) => p.payout_type.replace('_', ' ') },
              {
                label: 'Method',
                cell: (p) =>
                  (p.method === 'bank_transfer' ? 'Bank transfer' : 'Cash') +
                  (p.reference ? `, ref ${p.reference}` : ''),
              },
              {
                label: 'Confirmation',
                cell: (p) =>
                  p.driver_ack_status === 'acknowledged'
                    ? 'Confirmed by driver'
                    : p.driver_ack_status === 'disputed'
                      ? `Disputed${p.driver_ack_note ? `: ${p.driver_ack_note}` : ''}`
                      : 'Recorded',
              },
              { label: 'Amount', num: true, cell: (p) => money(p.amount) },
            ]}
            footer={[
              'Total',
              '',
              '',
              '',
              sum(st.payouts ?? []),
            ]}
          />
        </ReportSection>
      )}

      <ReportSignatureFooter showSignatureBlock={sections.showSignatureBlock} />
    </article>
  );
}
