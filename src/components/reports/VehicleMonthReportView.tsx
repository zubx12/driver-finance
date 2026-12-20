'use client';

import type { VehicleMonthReport } from '@/lib/data/reports';
import { monthLabel } from '@/lib/data/settlements';
import type { EntryDetailData } from '@/components/admin/EntryDetailModal';
import { formatSar } from '@/lib/format';
import {
  EditedByAdminTag,
  ReportLines,
  ReportSection,
  ReportSignatureFooter,
  ReportTable,
  money,
} from './ReportTable';

const PAID_BY: Record<string, string> = { driver: 'Driver', company: 'Company', office: 'Office' };
const until = (to: string | null) => (to ? `to ${to}` : 'onward');

export interface VehicleReportPrintSections {
  summaryCards: boolean;
  drivers: boolean;
  dailySummary: boolean;
  rides: boolean;
  vouchers: boolean;
  expenses: boolean;
  adjustments: boolean;
  payout: boolean;
  splitByDriver: boolean;
  hideEmptySections: boolean;
  showSignatureBlock: boolean;
}

export const DEFAULT_VEHICLE_PRINT_SECTIONS: VehicleReportPrintSections = {
  summaryCards: true,
  drivers: true,
  dailySummary: true,
  rides: true,
  vouchers: true,
  expenses: true,
  adjustments: true,
  payout: true,
  splitByDriver: true,
  hideEmptySections: true,
  showSignatureBlock: false,
};

type RideItem = NonNullable<VehicleMonthReport['rides']>[number];
type ExpenseItem = VehicleMonthReport['expenses'][number];

function buildVehicleDriverGroups(
  r: VehicleMonthReport,
  rides: RideItem[],
  expenses: ExpenseItem[]
): { key: string; name: string; spanLabel: string; rides: RideItem[]; expenses: ExpenseItem[] }[] {
  const spanByDriver = new Map<string, string>();
  for (const d of r.drivers) {
    const label = `${d.from} ${until(d.to)}`;
    spanByDriver.set(d.driver, label);
  }

  const orderMap = new Map<
    string,
    { key: string; name: string; from: string; to: string; rides: RideItem[]; expenses: ExpenseItem[] }
  >();

  const ensure = (rawName: string | null | undefined, date: string) => {
    const name = rawName?.trim() || 'Unassigned / Office';
    const existing = orderMap.get(name);
    if (existing) {
      if (date < existing.from) existing.from = date;
      if (date > existing.to) existing.to = date;
      return existing;
    }
    const created = {
      key: name,
      name,
      from: date,
      to: date,
      rides: [],
      expenses: [],
    };
    orderMap.set(name, created);
    return created;
  };

  for (const ride of rides) {
    ensure(ride.driver, ride.date).rides.push(ride);
  }
  for (const exp of expenses) {
    ensure(exp.driver, exp.date).expenses.push(exp);
  }

  // Also include drivers from assignment table who had 0 rides/expenses if needed
  for (const d of r.drivers) {
    if (!orderMap.has(d.driver)) {
      orderMap.set(d.driver, {
        key: d.driver,
        name: d.driver,
        from: d.from,
        to: d.to ?? r.period_end,
        rides: [],
        expenses: [],
      });
    }
  }

  return Array.from(orderMap.values())
    .sort((a, b) => a.from.localeCompare(b.from))
    .map((g) => ({
      key: g.key,
      name: g.name,
      spanLabel: spanByDriver.get(g.name) ?? (g.from === g.to ? g.from : `${g.from} to ${g.to}`),
      rides: g.rides,
      expenses: g.expenses,
    }));
}

/** The monthly vehicle report (sections toggleable for screen & print). */
export function VehicleMonthReportView({
  r,
  sections = DEFAULT_VEHICLE_PRINT_SECTIONS,
  selectedDrivers = null,
  paymentFilter = 'all',
  searchQuery = '',
  onReceipt,
  onInspectEntry,
}: {
  r: VehicleMonthReport;
  sections?: VehicleReportPrintSections;
  selectedDrivers?: string[] | null;
  paymentFilter?: 'all' | 'Cash' | 'Voucher';
  searchQuery?: string;
  onReceipt?: (path: string) => void;
  onInspectEntry?: (entry: EntryDetailData) => void;
}) {
  const p = r.payout;
  const vehicleLabel = `${r.vehicle.plate_number} · ${r.vehicle.make} ${r.vehicle.model}`;
  const allRides = r.rides ?? [];
  const q = searchQuery.trim().toLowerCase();

  const allowedDrivers =
    selectedDrivers && selectedDrivers.length > 0 ? new Set(selectedDrivers) : null;

  const matchesRideSearch = (x: RideItem) => {
    if (!q) return true;
    return [x.route, x.notes, x.payer, x.reference, x.driver, x.payment_method]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  };

  const filteredRides = allRides.filter((x) => {
    if (allowedDrivers && !allowedDrivers.has(x.driver?.trim() || 'Unassigned / Office')) {
      return false;
    }
    if (paymentFilter !== 'all' && x.payment_method !== paymentFilter) return false;
    return matchesRideSearch(x);
  });

  const filteredVouchers = r.vouchers.filter((v) => {
    if (paymentFilter === 'Cash') return false;
    if (allowedDrivers && !allowedDrivers.has(v.driver?.trim() || 'Unassigned / Office')) {
      return false;
    }
    if (!q) return true;
    return [v.payer, v.reference, v.driver]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const filteredExpenses = r.expenses.filter((e) => {
    if (allowedDrivers && !allowedDrivers.has(e.driver?.trim() || 'Unassigned / Office')) {
      return false;
    }
    if (!q) return true;
    return [e.category, e.description, e.driver]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const hasSubFilter = Boolean(allowedDrivers || paymentFilter !== 'all' || q);

  const driverGroups = buildVehicleDriverGroups(r, filteredRides, filteredExpenses).filter(
    (g) => !allowedDrivers || allowedDrivers.has(g.key)
  );
  const multipleDrivers = driverGroups.length > 1;
  const splitTables = sections.splitByDriver && multipleDrivers;

  const totalCash = filteredRides
    .filter((x) => x.payment_method === 'Cash')
    .reduce((s, x) => s + Number(x.amount), 0);
  const totalVouchers = filteredRides
    .filter((x) => x.payment_method === 'Voucher')
    .reduce((s, x) => s + Number(x.amount), 0);
  const totalRevenue = filteredRides.reduce((s, x) => s + Number(x.amount), 0);
  const totalExpenses = filteredExpenses.reduce((s, x) => s + Number(x.amount), 0);

  const scopedDriverPayRows = allowedDrivers
    ? r.driver_pay.filter((d) => allowedDrivers.has(d.driver))
    : r.driver_pay;

  const driverPayTotal = hasSubFilter
    ? paymentFilter === 'all' && !q
      ? scopedDriverPayRows.reduce((s, d) => s + Number(d.amount), 0)
      : 0
    : p
      ? Number(p.driver_pay_total)
      : r.driver_pay.reduce((s, d) => s + Number(d.amount), 0);

  const netProfit = hasSubFilter
    ? totalRevenue - totalExpenses - driverPayTotal
    : p
      ? Number(p.company_net)
      : totalRevenue - totalExpenses - driverPayTotal;

  const driverTopLabel =
    driverGroups.length === 0
      ? 'No driver assigned'
      : driverGroups.length === 1
        ? `${driverGroups[0].name} (${driverGroups[0].spanLabel})`
        : driverGroups.map((g) => `${g.name} (${g.spanLabel})`).join(' · ');

  const renderRideColumns = (showDriverCol: boolean) => [
    { label: 'Date', cell: (x: RideItem) => x.date },
    ...(showDriverCol ? [{ label: 'Driver', cell: (x: RideItem) => x.driver ?? '–' }] : []),
    {
      label: 'Route & Notes',
      cell: (x: RideItem) => (
        <>
          <span>{x.route || '—'}</span>
          {x.notes && (
            <span className="block text-zinc-500 print:text-zinc-700">{x.notes}</span>
          )}
          <EditedByAdminTag
            editedAt={x.admin_edited_at}
            originalAmount={x.original_amount}
            currentAmount={x.amount}
            reason={x.admin_edit_reason}
          />
        </>
      ),
    },
    {
      label: 'Payment',
      cell: (x: RideItem) =>
        x.payment_method === 'Voucher'
          ? `V · ${x.payer ?? 'Unknown Payer'}${x.reference ? ` (#${x.reference})` : ''}`
          : x.payment_method,
    },
    { label: 'Status', cell: (x: RideItem) => x.payment_status },
    { label: 'Amount', num: true, cell: (x: RideItem) => money(x.amount) },
    ...(onInspectEntry
      ? [
          {
            label: 'Details',
            cell: (x: RideItem) => (
              <button
                type="button"
                className="text-navy dark:text-gold underline print:hidden cursor-pointer"
                onClick={() =>
                  onInspectEntry({
                    kind: 'ride',
                    id: x.ride_id,
                    date: x.date,
                    createdAt: x.created_at,
                    amount: Number(x.amount),
                    driverName: x.driver,
                    vehicleLabel,
                    paymentMethod: x.payment_method,
                    paymentStatus: x.payment_status,
                    payerName: x.payer,
                    reference: x.reference,
                    route: x.route,
                    notes: x.notes,
                    collectedBy: x.collected_by,
                    collectedByRole: x.collected_by_role,
                    collectedAt: x.collected_at,
                    originalAmount: x.original_amount ?? null,
                    adminEditedAt: x.admin_edited_at ?? null,
                    adminEditReason: x.admin_edit_reason ?? null,
                  })
                }
              >
                View
              </button>
            ),
          },
        ]
      : []),
  ];

  const renderExpenseColumns = (showDriverCol: boolean) => [
    { label: 'Date', cell: (e: ExpenseItem) => e.date },
    {
      label: 'Category',
      cell: (e: ExpenseItem) => (
        <>
          {e.category}
          {e.kind === 'charged' && (
            <span className="text-zinc-500"> (charged to vehicle)</span>
          )}
          {e.description && (
            <span className="block text-zinc-500 print:text-zinc-700">{e.description}</span>
          )}
          <EditedByAdminTag
            editedAt={e.admin_edited_at}
            originalAmount={e.original_amount}
            currentAmount={e.amount}
            reason={e.admin_edit_reason}
          />
        </>
      ),
    },
    { label: 'Paid by', cell: (e: ExpenseItem) => PAID_BY[e.paid_by] ?? e.paid_by },
    ...(showDriverCol ? [{ label: 'Driver', cell: (e: ExpenseItem) => e.driver ?? '' }] : []),
    { label: 'Amount', num: true, cell: (e: ExpenseItem) => money(e.amount) },
    ...(onReceipt || onInspectEntry
      ? [
          {
            label: 'Actions',
            cell: (e: ExpenseItem) => (
              <span className="inline-flex items-center gap-2 print:hidden">
                {onInspectEntry && (
                  <button
                    type="button"
                    className="text-navy dark:text-gold underline cursor-pointer"
                    onClick={() =>
                      onInspectEntry({
                        kind: 'expense',
                        id: e.id,
                        date: e.date,
                        createdAt: e.created_at ?? null,
                        amount: Number(e.amount),
                        driverName: e.driver,
                        vehicleLabel,
                        category: e.category,
                        description: e.description,
                        allocation: e.allocation ?? (e.kind === 'vehicle' ? 'Vehicle' : 'Driver'),
                        reviewStatus: e.review_status ?? null,
                        paymentMethod: e.payment_method,
                        paidBy: e.paid_by,
                        receiptUrl: e.receipt,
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
  ];

  const hideEmpty = sections.hideEmptySections;

  return (
    <article className="space-y-6 text-zinc-900 dark:text-zinc-100 print:text-black">
      {/* Executive Color Letterhead + Driver on Top */}
      <header className="rounded-xl border border-navy/20 overflow-hidden [print-color-adjust:exact]">
        <div className="bg-navy text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-gold">
              {r.period_start.slice(0, 7) === r.period_end.slice(0, 7) &&
              r.period_start.endsWith('-01') &&
              Number(r.period_end.slice(8)) >= 28
                ? `Monthly Vehicle Report · ${monthLabel(r.period_start.slice(0, 7))}`
                : `Custom Vehicle Report · ${r.period_start} to ${r.period_end}`}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
              {vehicleLabel} {r.vehicle.year}
            </h1>
          </div>
          <div className="text-right">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                p?.status === 'finalized'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
              }`}
            >
              {p
                ? p.status === 'finalized'
                  ? 'FINALIZED'
                  : p.status === 'draft'
                    ? 'LIVE · DRAFT'
                    : 'LIVE'
                : 'OPEN'}
            </span>
            <p className="text-[11px] text-white/80 mt-1">
              {r.period_start} to {r.period_end}
            </p>
          </div>
        </div>
        <div className="bg-slate-50 dark:bg-zinc-900/70 px-5 py-2.5 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold uppercase tracking-wider text-zinc-500 mr-2">
              {driverGroups.length > 1 ? 'Drivers in Period:' : 'Driver:'}
            </span>
            <span className="font-bold text-ink">{driverTopLabel}</span>
          </div>
          {multipleDrivers && (
            <span className="text-[11px] font-semibold text-navy dark:text-gold">
              Split mid-month ({driverGroups.length} driver periods)
            </span>
          )}
        </div>
      </header>

      {/* Color-Coded Executive Summary Cards */}
      {sections.summaryCards && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 [print-color-adjust:exact]">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/40 dark:bg-emerald-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Cash Revenue
            </p>
            <p className="text-base font-bold text-emerald-900 dark:text-emerald-200 tabular-nums mt-0.5">
              {formatSar(totalCash)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              V (Vouchers)
            </p>
            <p className="text-base font-bold text-amber-900 dark:text-amber-200 tabular-nums mt-0.5">
              {formatSar(totalVouchers)}
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 dark:border-rose-900/40 dark:bg-rose-950/20 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              Expenses
            </p>
            <p className="text-base font-bold text-rose-900 dark:text-rose-200 tabular-nums mt-0.5">
              {formatSar(totalExpenses)}
            </p>
          </div>
          <div className="rounded-xl border border-navy/20 bg-navy/5 dark:border-slate-700 dark:bg-slate-900/50 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-navy dark:text-gold">
              Driver Pay
            </p>
            <p className="text-base font-bold text-ink tabular-nums mt-0.5">
              {formatSar(driverPayTotal)}
            </p>
          </div>
          <div
            className={`col-span-2 sm:col-span-1 rounded-xl border px-3.5 py-2.5 ${
              netProfit >= 0
                ? 'border-emerald-300 bg-emerald-100/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                : 'border-rose-300 bg-rose-100/70 dark:border-rose-800 dark:bg-rose-950/30'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
              {hasSubFilter
                ? 'Filtered Net'
                : p?.status === 'finalized'
                  ? 'Company Net'
                  : 'Company Net (Live)'}
            </p>
            <p className="text-base font-bold text-ink tabular-nums mt-0.5">
              {formatSar(netProfit)}
            </p>
          </div>
        </div>
      )}

      {sections.drivers && (!hideEmpty || r.drivers.length > 0) && (
        <ReportSection title="1. Drivers Assigned" accent="navy">
          <ReportTable
            rows={r.drivers}
            empty="No driver assignment recorded in this month."
            columns={[
              { label: 'Driver', cell: (d) => d.driver },
              { label: 'Dates', cell: (d) => `${d.from} ${until(d.to)}` },
            ]}
          />
        </ReportSection>
      )}

      {sections.dailySummary && (!hideEmpty || r.revenue_by_day.length > 0) && (
        <ReportSection title="2. Revenue by Day" accent="emerald">
          <ReportTable
            rows={r.revenue_by_day}
            empty="No rides in this month."
            columns={[
              { label: 'Date', cell: (d) => d.date },
              { label: 'Rides', num: true, cell: (d) => d.rides },
              { label: 'Cash', num: true, cell: (d) => money(d.cash) },
              { label: 'V', num: true, cell: (d) => money(d.vouchers) },
              ...(r.revenue_totals.other
                ? [
                    {
                      label: 'Other',
                      num: true,
                      cell: (d: VehicleMonthReport['revenue_by_day'][number]) => money(d.other),
                    },
                  ]
                : []),
              { label: 'Total', num: true, cell: (d) => money(d.total) },
            ]}
            footer={[
              'Total',
              r.revenue_totals.rides,
              money(r.revenue_totals.cash),
              money(r.revenue_totals.vouchers),
              ...(r.revenue_totals.other ? [money(r.revenue_totals.other)] : []),
              money(r.revenue_totals.total),
            ]}
          />
        </ReportSection>
      )}

      {sections.rides && (!hideEmpty || filteredRides.length > 0) && (
        <ReportSection
          title="All Rides (Itemized Details)"
          accent="emerald"
          note={`${filteredRides.length} ride${filteredRides.length === 1 ? '' : 's'} · Total ${formatSar(totalRevenue)}`}
        >
          {splitTables ? (
            <div className="space-y-4">
              {driverGroups.map((g, idx) =>
                hideEmpty && g.rides.length === 0 ? null : (
                  <div key={g.key} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 dark:bg-zinc-900/70 px-3 py-1.5 text-xs font-bold text-navy dark:text-gold [print-color-adjust:exact]">
                      <span>
                        {idx + 1}. {g.name} · {g.spanLabel}
                      </span>
                      <span className="tabular-nums">
                        {g.rides.length} rides ·{' '}
                        {formatSar(g.rides.reduce((s, x) => s + Number(x.amount), 0))}
                      </span>
                    </div>
                    <ReportTable
                      rows={g.rides}
                      empty="No rides for this driver."
                      columns={renderRideColumns(false)}
                      footer={[
                        'Subtotal',
                        '',
                        '',
                        '',
                        money(g.rides.reduce((t, x) => t + Number(x.amount), 0)),
                        ...(onInspectEntry ? [''] : []),
                      ]}
                    />
                  </div>
                )
              )}
            </div>
          ) : (
            <ReportTable
              rows={filteredRides}
              empty="No individual rides in this month."
              columns={renderRideColumns(multipleDrivers)}
              footer={[
                'Total',
                ...(multipleDrivers ? [''] : []),
                '',
                '',
                '',
                money(totalRevenue),
                ...(onInspectEntry ? [''] : []),
              ]}
            />
          )}
        </ReportSection>
      )}

      {sections.vouchers && (!hideEmpty || filteredVouchers.length > 0) && (
        <ReportSection
          title="3. V (Vouchers)"
          accent="amber"
          note={`Outstanding ${formatSar(r.revenue_totals.vouchers_outstanding)} · Collected ${formatSar(r.revenue_totals.vouchers_collected)}`}
        >
          <ReportTable
            rows={filteredVouchers}
            empty="No vouchers in this month."
            columns={[
              { label: 'Date', cell: (v) => v.date },
              {
                label: 'Payer',
                cell: (v) => (
                  <>
                    <span>{v.payer ?? '–'}</span>
                    <EditedByAdminTag
                      editedAt={v.admin_edited_at}
                      originalAmount={v.original_amount}
                      currentAmount={v.amount}
                      reason={v.admin_edit_reason}
                    />
                  </>
                ),
              },
              { label: 'Ref', cell: (v) => v.reference ?? '' },
              { label: 'Amount', num: true, cell: (v) => money(v.amount) },
              { label: 'Status', cell: (v) => v.status },
              {
                label: 'Collected by',
                cell: (v) =>
                  v.collected_by
                    ? `${v.collected_by} (${v.collected_by_role})${v.collected_at ? `, ${v.collected_at.slice(0, 10)}` : ''}`
                    : '',
              },
            ]}
          />
        </ReportSection>
      )}

      {sections.expenses && (!hideEmpty || filteredExpenses.length > 0) && (
        <ReportSection
          title="4. Expenses"
          accent="rose"
          note={`Total ${formatSar(totalExpenses)}`}
        >
          {splitTables ? (
            <div className="space-y-4">
              {driverGroups.map((g, idx) =>
                hideEmpty && g.expenses.length === 0 ? null : (
                  <div key={g.key} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50/80 dark:bg-rose-950/20 px-3 py-1.5 text-xs font-bold text-rose-800 dark:text-rose-300 [print-color-adjust:exact]">
                      <span>
                        {idx + 1}. {g.name} · {g.spanLabel}
                      </span>
                      <span className="tabular-nums">
                        {formatSar(g.expenses.reduce((s, x) => s + Number(x.amount), 0))}
                      </span>
                    </div>
                    <ReportTable
                      rows={g.expenses}
                      empty="No expenses for this driver."
                      columns={renderExpenseColumns(false)}
                      footer={[
                        'Subtotal',
                        '',
                        '',
                        money(g.expenses.reduce((t, e) => t + Number(e.amount), 0)),
                        ...(onReceipt || onInspectEntry ? [''] : []),
                      ]}
                    />
                  </div>
                )
              )}
            </div>
          ) : (
            <ReportTable
              rows={filteredExpenses}
              empty="No expenses in this month."
              columns={renderExpenseColumns(multipleDrivers)}
              footer={[
                'Total',
                '',
                '',
                ...(multipleDrivers ? [''] : []),
                money(totalExpenses),
                ...(onReceipt || onInspectEntry ? [''] : []),
              ]}
            />
          )}
        </ReportSection>
      )}

      {sections.adjustments && (!hideEmpty || r.adjustments.length > 0) && (
        <ReportSection title="5. Corrections (Adjustments)" accent="rose">
          <ReportTable
            rows={r.adjustments}
            empty="No adjustments."
            columns={[
              { label: 'Reason', cell: (a) => a.reason },
              { label: 'Recorded', cell: (a) => a.created_at.slice(0, 10) },
              { label: 'Amount', num: true, cell: (a) => money(a.amount) },
            ]}
          />
        </ReportSection>
      )}

      {sections.payout &&
        (p ? (
          <>
            {(!hideEmpty || r.driver_pay.length > 0) && (
              <ReportSection title="6. Driver Pay" accent="navy">
                <ReportTable
                  rows={r.driver_pay}
                  empty="No driver pay for this month."
                  columns={[
                    { label: 'Driver', cell: (d) => d.driver },
                    {
                      label: 'Terms',
                      cell: (d) =>
                        d.type === 'commission'
                          ? `${d.commission_percentage}% commission${d.base_net != null ? ` of ${money(d.base_net)}` : ''}`
                          : `Salary ${money(d.fixed_salary_amount)}${d.days_applied != null ? ` for ${d.days_applied} days` : ''}`,
                    },
                    { label: 'Bonus', num: true, cell: (d) => money(d.bonus_amount) },
                    { label: 'Pay', num: true, cell: (d) => money(d.amount) },
                  ]}
                />
              </ReportSection>
            )}

            <ReportSection title="7. Company Net" accent="navy">
              <ReportLines
                lines={[
                  { label: 'Revenue', value: p.total_revenue },
                  { label: 'Vehicle expenses', value: -p.total_expenses },
                  { label: 'Office expenses', value: -p.company_expenses },
                  { label: 'Charged expenses', value: -p.charged_expenses },
                  { label: 'Adjustments', value: p.adjustments_total },
                  { label: 'Driver pay', value: -p.driver_pay_total },
                  ...(p.loss_brought_forward
                    ? [{ label: 'Loss brought forward', value: -p.loss_brought_forward }]
                    : []),
                  { label: 'Company net', value: p.company_net, bold: true },
                  ...(p.loss_carried_forward
                    ? [{ label: 'Loss carried to next month', value: p.loss_carried_forward }]
                    : []),
                ]}
              />
              {p.admin_notes && (
                <p className="text-xs text-zinc-500 print:text-zinc-700">Note: {p.admin_notes}</p>
              )}
            </ReportSection>
          </>
        ) : (
          !hideEmpty && (
            <ReportSection title="6–7. Driver Pay & Company Net" accent="navy">
              <p className="text-sm text-zinc-500">
                The payout for this month has not been calculated yet (Salary Runs).
              </p>
            </ReportSection>
          )
        ))}

      <ReportSignatureFooter showSignatureBlock={sections.showSignatureBlock} />
    </article>
  );
}
