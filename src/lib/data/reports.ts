import { createClient } from '@/lib/supabase/client';
import type { DriverPayout, DriverSettlement } from '@/lib/data/settlements';
import type { CsvCell } from '@/lib/csv';

// Monthly vehicle report and driver statement (Phase 7F, money-flow plan §5).
// Both come from one database call each, so the printed figures are the same
// as the payout engine, the driver settlement and the voucher handover.

type Num = number;

export interface VehicleMonthReport {
  vehicle: { id: string; plate_number: string; make: string; model: string; year: number };
  period_start: string;
  period_end: string;
  drivers: { driver: string; from: string; to: string | null }[];
  pay_terms: {
    driver: string; type: 'commission' | 'fixed_salary'; commission_percentage: Num | null;
    fixed_salary_amount: Num | null; bonus_rate: Num | null; from: string; to: string | null;
  }[];
  revenue_by_day: { date: string; rides: Num; cash: Num; vouchers: Num; other: Num; total: Num }[];
  rides?: {
    ride_id: string; date: string; created_at: string | null; driver: string | null;
    payment_method: string; payment_status: string; payer: string | null; reference: string | null;
    route: string | null; notes: string | null; amount: Num;
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
    collected_by: string | null; collected_by_role: string | null; collected_at: string | null;
  }[];
  revenue_totals: {
    rides: Num; cash: Num; vouchers: Num; other: Num; total: Num;
    vouchers_outstanding: Num; vouchers_collected: Num;
  };
  vouchers: {
    ride_id: string; date: string; driver: string | null; payer: string | null; reference: string | null;
    amount: Num; status: string;
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
    collected_by: string | null; collected_by_role: string | null; collected_at: string | null;
  }[];
  expenses: {
    id: string; date: string; created_at?: string | null; kind: 'vehicle' | 'charged'; category: string; description: string | null;
    amount: Num; paid_by: 'driver' | 'company' | 'office'; payment_method: string;
    allocation?: string | null; review_status?: string | null; driver: string | null; receipt: string | null;
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
  }[];
  adjustments: { amount: Num; reason: string; source_type: string | null; created_at: string }[];
  payout: null | {
    calculation_id: string | null; status: 'draft' | 'finalized' | 'live';
    total_revenue: Num; total_expenses: Num; company_expenses: Num; charged_expenses: Num;
    adjustments_total: Num; driver_pay_total: Num; net_revenue: Num;
    loss_brought_forward: Num; loss_carried_forward: Num; company_net: Num;
    admin_notes: string | null; calculated_at: string | null; finalized_at: string | null;
  };
  driver_pay: {
    driver: string; type: 'commission' | 'fixed_salary'; commission_percentage: Num | null;
    fixed_salary_amount: Num | null; bonus_rate: Num | null; days_applied: Num | null; base_net: Num | null;
    commission_amount: Num; salary_amount: Num; bonus_amount: Num; amount: Num;
  }[];
}

export interface DriverStatement {
  settlement: DriverSettlement;
  live_estimated_pay?: Num;
  /** Employment periods touching the month (joined, last working day, left). */
  employment?: { joined_on: string; last_working_day: string | null; left_on: string | null; leave_reason: string | null }[];
  assignments: { vehicle: string; from: string; to: string | null }[];
  cash_rides: {
    id?: string; date: string; created_at?: string | null; vehicle: string | null; route?: string | null; notes?: string | null; amount: Num;
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
  }[];
  vouchers_collected: {
    id?: string; ride_date: string; collected_on: string; vehicle: string | null; payer: string | null;
    reference: string | null; route?: string | null; notes?: string | null; amount: Num;
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
  }[];
  expenses_paid: {
    id?: string; date: string; created_at?: string | null; vehicle: string | null; category: string; description: string | null;
    allocation?: string | null; payment_method?: string | null; receipt?: string | null; amount: Num;
    from: 'cash in hand' | 'own money';
    original_amount?: Num | null; admin_edited_at?: string | null; admin_edit_reason?: string | null;
  }[];
  handovers: {
    date: string; amount: Num; status: 'submitted' | 'confirmed' | 'disputed'; method: string;
    reference: string | null; admin_note: string | null;
  }[];
  payouts?: DriverPayout[];
}

export async function fetchVehicleMonthReport(vehicleId: string, month: string): Promise<VehicleMonthReport> {
  const { data, error } = await createClient().rpc('get_vehicle_month_report', { p_vehicle_id: vehicleId, p_month: `${month}-01` });
  if (error) throw new Error(error.message);
  return data as VehicleMonthReport;
}

export async function fetchDriverStatement(driverId: string, month: string): Promise<DriverStatement> {
  const { data, error } = await createClient().rpc('get_driver_statement', { p_driver_id: driverId, p_month: `${month}-01` });
  if (error) throw new Error(error.message);
  return data as DriverStatement;
}

const PAID_BY: Record<string, string> = { driver: 'Driver', company: 'Company', office: 'Office' };

/** The whole vehicle report as CSV rows, one section after another. */
export function vehicleReportCsv(r: VehicleMonthReport): CsvCell[][] {
  const rows: CsvCell[][] = [
    ['Monthly vehicle report', `${r.vehicle.plate_number} ${r.vehicle.make} ${r.vehicle.model}`],
    ['Period', r.period_start, r.period_end],
    [],
    ['Drivers'], ['Driver', 'From', 'To'],
    ...r.drivers.map(d => [d.driver, d.from, d.to]),
    [],
    ['Revenue by day'], ['Date', 'Rides', 'Cash', 'Vouchers', 'Other', 'Total'],
    ...r.revenue_by_day.map(d => [d.date, d.rides, d.cash, d.vouchers, d.other, d.total]),
    ['Total', r.revenue_totals.rides, r.revenue_totals.cash, r.revenue_totals.vouchers, r.revenue_totals.other, r.revenue_totals.total],
    [],
    ...(r.rides && r.rides.length > 0 ? [
      ['All rides'], ['Date', 'Driver', 'Payment', 'Status', 'Payer', 'Reference', 'Route', 'Notes', 'Amount'],
      ...r.rides.map(x => [x.date, x.driver, x.payment_method, x.payment_status, x.payer, x.reference, x.route, x.notes, x.amount]),
      [],
    ] : []),
    ['Vouchers'], ['Date', 'Driver', 'Payer', 'Reference', 'Amount', 'Status', 'Collected by', 'Collected at'],
    ...r.vouchers.map(v => [
      v.date, v.driver, v.payer, v.reference, v.amount, v.status,
      v.collected_by ? `${v.collected_by} (${v.collected_by_role})` : '', v.collected_at,
    ]),
    [],
    ['Expenses'], ['Date', 'Type', 'Category', 'Description', 'Amount', 'Paid by', 'Method', 'Driver'],
    ...r.expenses.map(e => [e.date, e.kind === 'vehicle' ? 'Vehicle' : 'Charged to vehicle', e.category, e.description,
      e.amount, PAID_BY[e.paid_by] ?? e.paid_by, e.payment_method, e.driver]),
    [],
    ['Adjustments'], ['Amount', 'Reason', 'Recorded'],
    ...r.adjustments.map(a => [a.amount, a.reason, a.created_at]),
    [],
  ];
  if (r.payout) {
    const p = r.payout;
    rows.push(
      ['Payout', p.status],
      ['Revenue', p.total_revenue], ['Vehicle expenses', -p.total_expenses], ['Office expenses', -p.company_expenses],
      ['Charged expenses', -p.charged_expenses], ['Adjustments', p.adjustments_total],
      ['Driver pay', -p.driver_pay_total], ['Loss brought forward', -p.loss_brought_forward],
      ['Vehicle net', p.net_revenue], ['Company net', p.company_net], ['Loss carried forward', p.loss_carried_forward],
      [],
      ['Driver pay'], ['Driver', 'Type', 'Rate', 'Days', 'Base', 'Commission', 'Salary', 'Bonus', 'Total'],
      ...r.driver_pay.map(d => [d.driver, d.type, d.type === 'commission' ? `${d.commission_percentage}%` : d.fixed_salary_amount,
        d.days_applied, d.base_net, d.commission_amount, d.salary_amount, d.bonus_amount, d.amount]),
    );
  } else {
    rows.push(['Payout', 'not calculated yet']);
  }
  return rows;
}

/** The driver statement as CSV rows. */
export function driverStatementCsv(st: DriverStatement, driverName: string): CsvCell[][] {
  const s = st.settlement;
  return [
    ['Driver statement', driverName],
    ['Period', s.period_start, s.period_end, s.status === 'closed' ? 'Settled' : 'Open'],
    ...(st.employment ?? []).map(e => ['Employment', `joined ${e.joined_on}`,
      e.last_working_day ? `last working day ${e.last_working_day}` : '', e.left_on ? `left ${e.left_on}` : '', e.leave_reason ?? '']),
    [],
    ['Opening balance', s.opening_balance], ['Cash collected', s.cash_collected], ['Vouchers collected', s.vouchers_collected],
    ['Expenses paid', -s.expenses_paid], ['Driver pay', -s.driver_pay], ['Handed over (confirmed)', -s.handovers_confirmed],
    ...(Number(s.payouts_paid ?? 0) > 0 ? [['Payouts paid to driver', s.payouts_paid ?? 0]] : []),
    ['Closing balance', s.closing_balance],
    ...(s.status === 'closed' ? [
      ['Paid at settlement', s.settled_amount ?? 0],
      ...(Number(s.written_off ?? 0) > 0 ? [['Written off', s.written_off ?? 0, s.write_off_reason ?? '']] : []),
      ['Carried to next month', s.carried_forward ?? 0],
    ] : []),
    [],
    ['Cash rides'], ['Date', 'Vehicle', 'Route', 'Notes', 'Amount'],
    ...st.cash_rides.map(r => [r.date, r.vehicle, r.route ?? '', r.notes ?? '', r.amount]),
    [],
    ['Vouchers collected'], ['Ride date', 'Collected on', 'Vehicle', 'Payer', 'Reference', 'Route', 'Amount'],
    ...st.vouchers_collected.map(v => [v.ride_date, v.collected_on, v.vehicle, v.payer, v.reference, v.route ?? '', v.amount]),
    [],
    ['Expenses paid by the driver'], ['Date', 'Vehicle', 'Category', 'Description', 'Paid from', 'Amount'],
    ...st.expenses_paid.map(e => [e.date, e.vehicle, e.category, e.description, e.from, e.amount]),
    [],
    ['Cash handovers'], ['Date', 'Amount', 'Status', 'Method', 'Reference', 'Office note'],
    ...st.handovers.map(h => [h.date, h.amount, h.status, h.method, h.reference, h.admin_note]),
  ];
}
