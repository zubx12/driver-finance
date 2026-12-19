'use client';

import type { VehicleMonthReport } from '@/lib/data/reports';
import { monthLabel } from '@/lib/data/settlements';
import type { EntryDetailData } from '@/components/admin/EntryDetailModal';
import { ReportLines, ReportSection, ReportTable, money } from './ReportTable';

const PAID_BY: Record<string, string> = { driver: 'Driver', company: 'Company', office: 'Office' };
const until = (to: string | null) => (to ? `to ${to}` : 'onward');

export interface VehicleReportPrintSections {
  drivers: boolean;
  dailySummary: boolean;
  rides: boolean;
  vouchers: boolean;
  expenses: boolean;
  adjustments: boolean;
  payout: boolean;
}

export const DEFAULT_VEHICLE_PRINT_SECTIONS: VehicleReportPrintSections = {
  drivers: true,
  dailySummary: true,
  rides: true,
  vouchers: true,
  expenses: true,
  adjustments: true,
  payout: true,
};

/** The monthly vehicle report (sections toggleable for screen & print). */
export function VehicleMonthReportView({
  r,
  sections = DEFAULT_VEHICLE_PRINT_SECTIONS,
  onReceipt,
  onInspectEntry,
}: {
  r: VehicleMonthReport;
  sections?: VehicleReportPrintSections;
  onReceipt?: (path: string) => void;
  onInspectEntry?: (entry: EntryDetailData) => void;
}) {
  const p = r.payout;
  const vehicleLabel = `${r.vehicle.plate_number} · ${r.vehicle.make} ${r.vehicle.model}`;
  const rides = r.rides ?? [];

  return (
    <article className="space-y-6 text-zinc-900 dark:text-zinc-100 print:text-black">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {vehicleLabel} {r.vehicle.year}
        </h1>
        <p className="text-sm text-zinc-500 print:text-zinc-700">
          Monthly vehicle report · {monthLabel(r.period_start.slice(0, 7))} ({r.period_start} to {r.period_end}) ·{' '}
          payout {p ? (p.status === 'finalized' ? 'finalized' : 'DRAFT, figures may still change') : 'not calculated yet'}
        </p>
      </header>

      {sections.drivers && (
        <ReportSection title="1. Drivers">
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

      {sections.dailySummary && (
        <ReportSection title="2. Revenue by day">
          <ReportTable
            rows={r.revenue_by_day}
            empty="No rides in this month."
            columns={[
              { label: 'Date', cell: (d) => d.date },
              { label: 'Rides', num: true, cell: (d) => d.rides },
              { label: 'Cash', num: true, cell: (d) => money(d.cash) },
              { label: 'Vouchers', num: true, cell: (d) => money(d.vouchers) },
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

      {sections.rides && (
        <ReportSection
          title="All rides (itemized details)"
          note={`${rides.length} ride${rides.length === 1 ? '' : 's'} · Total SAR ${money(r.revenue_totals.total)}`}
        >
          <ReportTable
            rows={rides}
            empty="No individual rides in this month."
            columns={[
              { label: 'Date', cell: (x) => x.date },
              { label: 'Driver', cell: (x) => x.driver ?? '–' },
              {
                label: 'Route & Notes',
                cell: (x) => (
                  <>
                    <span>{x.route || '—'}</span>
                    {x.notes && (
                      <span className="block text-zinc-500 print:text-zinc-700">{x.notes}</span>
                    )}
                  </>
                ),
              },
              {
                label: 'Payment',
                cell: (x) =>
                  x.payment_method === 'Voucher'
                    ? `Voucher · ${x.payer ?? 'Unknown Payer'}${x.reference ? ` (#${x.reference})` : ''}`
                    : x.payment_method,
              },
              { label: 'Status', cell: (x) => x.payment_status },
              { label: 'Amount', num: true, cell: (x) => money(x.amount) },
              ...(onInspectEntry
                ? [
                    {
                      label: 'Details',
                      cell: (x: NonNullable<VehicleMonthReport['rides']>[number]) => (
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
                            })
                          }
                        >
                          View
                        </button>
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
              money(rides.reduce((t, x) => t + Number(x.amount), 0)),
              ...(onInspectEntry ? [''] : []),
            ]}
          />
        </ReportSection>
      )}

      {sections.vouchers && (
        <ReportSection
          title="3. Vouchers"
          note={`Outstanding SAR ${money(r.revenue_totals.vouchers_outstanding)} · collected SAR ${money(r.revenue_totals.vouchers_collected)}`}
        >
          <ReportTable
            rows={r.vouchers}
            empty="No vouchers in this month."
            columns={[
              { label: 'Date', cell: (v) => v.date },
              { label: 'Payer', cell: (v) => v.payer ?? '–' },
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

      {sections.expenses && (
        <ReportSection title="4. Expenses">
          <ReportTable
            rows={r.expenses}
            empty="No expenses in this month."
            columns={[
              { label: 'Date', cell: (e) => e.date },
              {
                label: 'Category',
                cell: (e) => (
                  <>
                    {e.category}
                    {e.kind === 'charged' && (
                      <span className="text-zinc-500"> (charged to vehicle)</span>
                    )}
                    {e.description && (
                      <span className="block text-zinc-500 print:text-zinc-700">{e.description}</span>
                    )}
                  </>
                ),
              },
              { label: 'Paid by', cell: (e) => PAID_BY[e.paid_by] ?? e.paid_by },
              { label: 'Driver', cell: (e) => e.driver ?? '' },
              { label: 'Amount', num: true, cell: (e) => money(e.amount) },
              ...(onReceipt || onInspectEntry
                ? [
                    {
                      label: 'Actions',
                      cell: (e: VehicleMonthReport['expenses'][number]) => (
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
              money(r.expenses.reduce((t, e) => t + Number(e.amount), 0)),
              ...(onReceipt || onInspectEntry ? [''] : []),
            ]}
          />
        </ReportSection>
      )}

      {sections.adjustments && (
        <ReportSection title="5. Corrections (adjustments)">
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
            <ReportSection title="6. Driver pay">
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

            <ReportSection title="7. Company net">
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
          <ReportSection title="6-7. Driver pay and company net">
            <p className="text-sm text-zinc-500">
              The payout for this month has not been calculated yet (Salary Runs).
            </p>
          </ReportSection>
        ))}

      <footer className="text-[10px] text-zinc-400 print:text-zinc-600 pt-4">
        Printed {new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })} (Riyadh time)
      </footer>
    </article>
  );
}
