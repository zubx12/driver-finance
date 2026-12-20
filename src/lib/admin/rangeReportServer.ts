import { getServiceAdmin } from '@/lib/admin/fleetQueries';
import type { DriverStatement, VehicleMonthReport } from '@/lib/data/reports';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function addOneDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000) + 1);
}

function daysInMonthOf(isoDate: string): number {
  const [y, m] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

interface CompRow {
  id: string;
  driver_id: string;
  vehicle_id: string | null;
  compensation_type: 'commission' | 'fixed_salary';
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
  bonus_rate: number | null;
  effective_from: string;
  effective_to: string | null;
  drivers?: { name: string } | { name: string }[] | null;
}

function relName(rel: { name: string } | { name: string }[] | null | undefined): string | null {
  if (!rel) return null;
  return Array.isArray(rel) ? (rel[0]?.name ?? null) : rel.name;
}

/**
 * Estimates live driver pay over an arbitrary `[from, to]` date span using
 * `driver_compensation` segments overlapping that window and `rides`/`expenses` totals.
 */
async function computeLivePayLines(opts: {
  vehicleId?: string;
  driverId?: string;
  from: string;
  to: string;
}): Promise<
  Array<{
    driver_id: string;
    driver: string;
    vehicle_id: string | null;
    type: 'commission' | 'fixed_salary';
    commission_percentage: number | null;
    fixed_salary_amount: number | null;
    bonus_rate: number | null;
    days_applied: number;
    base_net: number;
    commission_amount: number;
    salary_amount: number;
    bonus_amount: number;
    amount: number;
  }>
> {
  const admin = getServiceAdmin();
  const toNext = addOneDay(opts.to);

  let compQ = admin
    .from('driver_compensation')
    .select(
      'id, driver_id, vehicle_id, compensation_type, commission_percentage, fixed_salary_amount, bonus_rate, effective_from, effective_to, drivers(name)'
    )
    .lte('effective_from', opts.to)
    .or(`effective_to.is.null,effective_to.gt.${opts.from}`)
    .order('driver_id')
    .order('effective_from');

  if (opts.vehicleId) compQ = compQ.eq('vehicle_id', opts.vehicleId);
  if (opts.driverId) compQ = compQ.eq('driver_id', opts.driverId);

  let dsQ = admin
    .from('daily_summary')
    .select('driver_id, vehicle_id, summary_date, net_revenue')
    .gte('summary_date', opts.from)
    .lte('summary_date', opts.to);

  if (opts.vehicleId) dsQ = dsQ.eq('vehicle_id', opts.vehicleId);
  if (opts.driverId) dsQ = dsQ.eq('driver_id', opts.driverId);

  const [compRes, dsRes] = await Promise.all([compQ, dsQ]);
  const comps = (compRes.data ?? []) as unknown as CompRow[];
  const summaries = (dsRes.data ?? []) as Array<{
    driver_id: string | null;
    vehicle_id: string | null;
    summary_date: string;
    net_revenue: number;
  }>;

  const lines: Array<{
    driver_id: string;
    driver: string;
    vehicle_id: string | null;
    type: 'commission' | 'fixed_salary';
    commission_percentage: number | null;
    fixed_salary_amount: number | null;
    bonus_rate: number | null;
    days_applied: number;
    base_net: number;
    commission_amount: number;
    salary_amount: number;
    bonus_amount: number;
    amount: number;
  }> = [];

  for (const c of comps) {
    if (!c.vehicle_id) continue;
    const segFrom = c.effective_from > opts.from ? c.effective_from : opts.from;
    const rawTo = c.effective_to && c.effective_to < toNext ? c.effective_to : toNext;
    if (rawTo <= segFrom) continue;

    // Convert exclusive `rawTo` back to inclusive end date for day calculation
    const segToIncDt = new Date(`${rawTo}T00:00:00Z`);
    segToIncDt.setUTCDate(segToIncDt.getUTCDate() - 1);
    const segToInc = segToIncDt.toISOString().slice(0, 10);
    const daysApplied = diffDaysInclusive(segFrom, segToInc);
    if (daysApplied <= 0) continue;

    const segNet = round2(
      summaries
        .filter(
          (s) =>
            s.vehicle_id === c.vehicle_id &&
            s.driver_id === c.driver_id &&
            s.summary_date >= segFrom &&
            s.summary_date < rawTo
        )
        .reduce((sum, s) => sum + Number(s.net_revenue ?? 0), 0)
    );

    let commissionAmount = 0;
    let salaryAmount = 0;
    let bonusAmount = 0;

    if (c.compensation_type === 'commission') {
      commissionAmount = round2((Math.max(segNet, 0) * Number(c.commission_percentage ?? 0)) / 100);
    } else {
      const monthDays = daysInMonthOf(segFrom);
      salaryAmount = round2((Number(c.fixed_salary_amount ?? 0) * daysApplied) / monthDays);
      if (segNet > 0 && Number(c.bonus_rate ?? 0) > 0) {
        bonusAmount = round2((segNet * Number(c.bonus_rate ?? 0)) / 100);
      }
    }

    lines.push({
      driver_id: c.driver_id,
      driver: relName(c.drivers) ?? 'Driver',
      vehicle_id: c.vehicle_id,
      type: c.compensation_type,
      commission_percentage: c.commission_percentage != null ? Number(c.commission_percentage) : null,
      fixed_salary_amount: c.fixed_salary_amount != null ? Number(c.fixed_salary_amount) : null,
      bonus_rate: c.bonus_rate != null ? Number(c.bonus_rate) : null,
      days_applied: daysApplied,
      base_net: segNet,
      commission_amount: commissionAmount,
      salary_amount: salaryAmount,
      bonus_amount: bonusAmount,
      amount: round2(commissionAmount + salaryAmount + bonusAmount),
    });
  }

  return lines;
}

export async function estimateDriverPayForPeriod(
  driverId: string,
  from: string,
  to: string
): Promise<number> {
  const lines = await computeLivePayLines({ driverId, from, to });
  return round2(lines.reduce((s, l) => s + l.amount, 0));
}

export async function fetchVehicleCustomRangeReport(
  vehicleId: string,
  from: string,
  to: string
): Promise<VehicleMonthReport> {
  const admin = getServiceAdmin();
  const fromMonthStart = `${from.slice(0, 7)}-01`;
  const toMonthStart = `${to.slice(0, 7)}-01`;

  const [vehRes, assignRes, compRes, ridesRes, expRes, adjRes, livePayLines] = await Promise.all([
    admin.from('vehicles').select('id, plate_number, make, model, year').eq('id', vehicleId).single(),
    admin
      .from('driver_vehicle_assignments')
      .select('assigned_from, assigned_to, drivers(name)')
      .eq('vehicle_id', vehicleId)
      .lte('assigned_from', to)
      .or(`assigned_to.is.null,assigned_to.gt.${from}`)
      .order('assigned_from'),
    admin
      .from('driver_compensation')
      .select(
        'compensation_type, commission_percentage, fixed_salary_amount, bonus_rate, effective_from, effective_to, drivers(name)'
      )
      .eq('vehicle_id', vehicleId)
      .lte('effective_from', to)
      .or(`effective_to.is.null,effective_to.gt.${from}`)
      .order('effective_from'),
    admin
      .from('rides')
      .select(
        'id, ride_date, created_at, payment_method, payment_status, payer_name, reference, route, notes, amount, original_amount, admin_edited_at, admin_edit_reason, collected_by_name, collected_by_role, collected_at, drivers(name), payers(name)'
      )
      .eq('vehicle_id', vehicleId)
      .gte('ride_date', from)
      .lte('ride_date', to)
      .order('ride_date')
      .order('created_at'),
    admin
      .from('expenses')
      .select(
        'id, expense_date, created_at, allocation, category, description, amount, original_amount, admin_edited_at, admin_edit_reason, paid_by, payment_method, review_status, receipt_image_url, vehicle_id, charged_vehicle_id, drivers(name)'
      )
      .gte('expense_date', from)
      .lte('expense_date', to)
      .or(
        `and(allocation.eq.Vehicle,vehicle_id.eq.${vehicleId}),and(review_status.eq.charged,charged_vehicle_id.eq.${vehicleId})`
      )
      .order('expense_date')
      .order('id'),
    admin
      .from('salary_adjustments')
      .select('amount, reason, source_type, created_at')
      .eq('vehicle_id', vehicleId)
      .gte('period_start', fromMonthStart)
      .lte('period_start', toMonthStart)
      .order('created_at'),
    computeLivePayLines({ vehicleId, from, to }),
  ]);

  if (vehRes.error || !vehRes.data) {
    throw new Error(vehRes.error?.message ?? 'Vehicle not found');
  }

  const ridesRaw = (ridesRes.data ?? []) as Array<{
    id: string;
    ride_date: string;
    created_at: string | null;
    payment_method: string;
    payment_status: string;
    payer_name: string | null;
    reference: string | null;
    route: string | null;
    notes: string | null;
    amount: number;
    original_amount: number | null;
    admin_edited_at: string | null;
    admin_edit_reason: string | null;
    collected_by_name: string | null;
    collected_by_role: string | null;
    collected_at: string | null;
    drivers: { name: string } | { name: string }[] | null;
    payers: { name: string } | { name: string }[] | null;
  }>;

  const rides = ridesRaw.map((r) => ({
    ride_id: r.id,
    date: r.ride_date,
    created_at: r.created_at,
    driver: relName(r.drivers),
    payment_method: r.payment_method,
    payment_status: r.payment_status,
    payer: relName(r.payers) ?? (r.payer_name?.trim() || null),
    reference: r.reference,
    route: r.route,
    notes: r.notes,
    amount: Number(r.amount),
    original_amount: r.original_amount != null ? Number(r.original_amount) : null,
    admin_edited_at: r.admin_edited_at,
    admin_edit_reason: r.admin_edit_reason,
    collected_by: r.collected_by_name,
    collected_by_role: r.collected_by_role,
    collected_at: r.collected_at,
  }));

  const byDayMap = new Map<
    string,
    { date: string; rides: number; cash: number; vouchers: number; other: number; total: number }
  >();
  let totalCash = 0;
  let totalVouchers = 0;
  let totalOther = 0;
  let vouchersOutstanding = 0;
  let vouchersCollected = 0;

  for (const r of rides) {
    const entry = byDayMap.get(r.date) ?? {
      date: r.date,
      rides: 0,
      cash: 0,
      vouchers: 0,
      other: 0,
      total: 0,
    };
    entry.rides += 1;
    entry.total = round2(entry.total + r.amount);
    if (r.payment_method === 'Cash') {
      entry.cash = round2(entry.cash + r.amount);
      totalCash = round2(totalCash + r.amount);
    } else if (r.payment_method === 'Voucher') {
      entry.vouchers = round2(entry.vouchers + r.amount);
      totalVouchers = round2(totalVouchers + r.amount);
      if (r.payment_status === 'Outstanding') vouchersOutstanding = round2(vouchersOutstanding + r.amount);
      if (r.payment_status === 'Collected') vouchersCollected = round2(vouchersCollected + r.amount);
    } else {
      entry.other = round2(entry.other + r.amount);
      totalOther = round2(totalOther + r.amount);
    }
    byDayMap.set(r.date, entry);
  }

  const totalRevenue = round2(totalCash + totalVouchers + totalOther);

  const expensesRaw = (expRes.data ?? []) as Array<{
    id: string;
    expense_date: string;
    created_at: string | null;
    allocation: string | null;
    category: string;
    description: string | null;
    amount: number;
    original_amount: number | null;
    admin_edited_at: string | null;
    admin_edit_reason: string | null;
    paid_by: 'driver' | 'company' | 'office';
    payment_method: string;
    review_status: string | null;
    receipt_image_url: string | null;
    drivers: { name: string } | { name: string }[] | null;
  }>;

  const expenses = expensesRaw.map((e) => ({
    id: e.id,
    date: e.expense_date,
    created_at: e.created_at,
    kind: (e.allocation === 'Vehicle' ? 'vehicle' : 'charged') as 'vehicle' | 'charged',
    category: e.category,
    description: e.description,
    amount: Number(e.amount),
    original_amount: e.original_amount != null ? Number(e.original_amount) : null,
    admin_edited_at: e.admin_edited_at,
    admin_edit_reason: e.admin_edit_reason,
    paid_by: e.paid_by,
    payment_method: e.payment_method,
    allocation: e.allocation,
    review_status: e.review_status,
    driver: relName(e.drivers),
    receipt: e.receipt_image_url,
  }));

  const vehicleExpenses = round2(
    expenses.filter((e) => e.kind === 'vehicle').reduce((s, e) => s + e.amount, 0)
  );
  const chargedExpenses = round2(
    expenses.filter((e) => e.kind === 'charged').reduce((s, e) => s + e.amount, 0)
  );
  const adjustments = (adjRes.data ?? []).map((a) => ({
    amount: Number(a.amount),
    reason: String(a.reason ?? ''),
    source_type: (a.source_type as string | null) ?? null,
    created_at: String(a.created_at),
  }));
  const adjustmentsTotal = round2(adjustments.reduce((s, a) => s + a.amount, 0));
  const driverPayTotal = round2(livePayLines.reduce((s, l) => s + l.amount, 0));
  const netRevenue = round2(totalRevenue - vehicleExpenses - chargedExpenses + adjustmentsTotal);
  const rawCompanyNet = round2(netRevenue - driverPayTotal);
  const companyNet = Math.max(rawCompanyNet, 0);
  const lossCarried = rawCompanyNet < 0 ? round2(-rawCompanyNet) : 0;

  return {
    vehicle: vehRes.data as VehicleMonthReport['vehicle'],
    period_start: from,
    period_end: to,
    drivers: (assignRes.data ?? []).map((a) => ({
      driver: relName(a.drivers) ?? 'Driver',
      from: String(a.assigned_from),
      to: a.assigned_to ? String(a.assigned_to) : null,
    })),
    pay_terms: (compRes.data ?? []).map((c) => ({
      driver: relName(c.drivers) ?? 'Driver',
      type: c.compensation_type as 'commission' | 'fixed_salary',
      commission_percentage: c.commission_percentage != null ? Number(c.commission_percentage) : null,
      fixed_salary_amount: c.fixed_salary_amount != null ? Number(c.fixed_salary_amount) : null,
      bonus_rate: c.bonus_rate != null ? Number(c.bonus_rate) : null,
      from: String(c.effective_from),
      to: c.effective_to ? String(c.effective_to) : null,
    })),
    revenue_by_day: Array.from(byDayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    rides,
    revenue_totals: {
      rides: rides.length,
      cash: totalCash,
      vouchers: totalVouchers,
      other: totalOther,
      total: totalRevenue,
      vouchers_outstanding: vouchersOutstanding,
      vouchers_collected: vouchersCollected,
    },
    vouchers: rides
      .filter((r) => r.payment_method === 'Voucher')
      .map((r) => ({
        ride_id: r.ride_id,
        date: r.date,
        driver: r.driver,
        payer: r.payer,
        reference: r.reference,
        route: r.route,
        amount: r.amount,
        status: r.payment_status,
        collected_by: r.collected_by,
        collected_by_role: r.collected_by_role,
        collected_at: r.collected_at,
        original_amount: r.original_amount,
        admin_edited_at: r.admin_edited_at,
        admin_edit_reason: r.admin_edit_reason,
      })),
    expenses,
    adjustments,
    payout: {
      calculation_id: null,
      status: 'live',
      total_revenue: totalRevenue,
      total_expenses: vehicleExpenses,
      company_expenses: 0,
      charged_expenses: chargedExpenses,
      adjustments_total: adjustmentsTotal,
      driver_pay_total: driverPayTotal,
      net_revenue: netRevenue,
      loss_brought_forward: 0,
      loss_carried_forward: lossCarried,
      company_net: companyNet,
      admin_notes: null,
      calculated_at: new Date().toISOString(),
      finalized_at: null,
    },
    driver_pay: livePayLines.map((l) => ({
      driver: l.driver,
      type: l.type,
      commission_percentage: l.commission_percentage,
      fixed_salary_amount: l.fixed_salary_amount,
      bonus_rate: l.bonus_rate,
      days_applied: l.days_applied,
      base_net: l.base_net,
      commission_amount: l.commission_amount,
      salary_amount: l.salary_amount,
      bonus_amount: l.bonus_amount,
      amount: l.amount,
    })),
  };
}

export async function fetchDriverCustomRangeStatement(
  driverId: string,
  from: string,
  to: string
): Promise<DriverStatement> {
  const admin = getServiceAdmin();
  const toNext = addOneDay(to);

  const [drvRes, empRes, assignRes, cashRes, voucherRes, expRes, handRes, payoutRes, livePayLines] =
    await Promise.all([
      admin.from('drivers').select('id, name, status').eq('id', driverId).single(),
      admin
        .from('driver_employment_periods')
        .select('joined_on, last_working_day, left_on, leave_reason')
        .eq('driver_id', driverId)
        .lte('joined_on', to)
        .or(`last_working_day.is.null,last_working_day.gte.${from}`)
        .order('joined_on'),
      admin
        .from('driver_vehicle_assignments')
        .select('assigned_from, assigned_to, vehicles(plate_number)')
        .eq('driver_id', driverId)
        .lte('assigned_from', to)
        .or(`assigned_to.is.null,assigned_to.gt.${from}`)
        .order('assigned_from'),
      admin
        .from('rides')
        .select(
          'id, ride_date, created_at, route, notes, amount, original_amount, admin_edited_at, admin_edit_reason, vehicles(plate_number)'
        )
        .eq('driver_id', driverId)
        .eq('payment_method', 'Cash')
        .neq('payment_status', 'Cancelled')
        .gte('ride_date', from)
        .lte('ride_date', to)
        .order('ride_date')
        .order('created_at'),
      admin
        .from('rides')
        .select(
          'id, ride_date, collected_at, payer_name, reference, route, notes, amount, original_amount, admin_edited_at, admin_edit_reason, vehicles(plate_number), payers(name)'
        )
        .eq('driver_id', driverId)
        .eq('payment_method', 'Voucher')
        .eq('payment_status', 'Collected')
        .eq('collected_by_role', 'driver')
        .gte('collected_at', `${from}T00:00:00+03:00`)
        .lt('collected_at', `${toNext}T00:00:00+03:00`)
        .order('collected_at'),
      admin
        .from('expenses')
        .select(
          'id, expense_date, created_at, category, description, allocation, payment_method, receipt_image_url, amount, original_amount, admin_edited_at, admin_edit_reason, vehicles(plate_number)'
        )
        .eq('driver_id', driverId)
        .eq('paid_by', 'driver')
        .gte('expense_date', from)
        .lte('expense_date', to)
        .order('expense_date')
        .order('created_at'),
      admin
        .from('cash_handovers')
        .select('handover_date, amount, status, method, reference, admin_note')
        .eq('driver_id', driverId)
        .gte('handover_date', from)
        .lte('handover_date', to)
        .order('handover_date')
        .order('created_at'),
      admin
        .from('driver_payouts')
        .select(
          'id, payout_date, amount, payout_type, method, reference, notes, driver_ack_status, driver_ack_at, driver_ack_note'
        )
        .eq('driver_id', driverId)
        .is('voided_at', null)
        .gte('payout_date', from)
        .lte('payout_date', to)
        .order('payout_date')
        .order('created_at'),
      computeLivePayLines({ driverId, from, to }),
    ]);

  if (drvRes.error || !drvRes.data) {
    throw new Error(drvRes.error?.message ?? 'Driver not found');
  }

  const plateOf = (rel: { plate_number: string } | { plate_number: string }[] | null | undefined) =>
    !rel ? null : Array.isArray(rel) ? (rel[0]?.plate_number ?? null) : rel.plate_number;

  const cashRides = (cashRes.data ?? []).map((r) => ({
    id: r.id as string,
    date: r.ride_date as string,
    created_at: r.created_at as string | null,
    vehicle: plateOf(r.vehicles),
    route: (r.route as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    amount: Number(r.amount),
    original_amount: r.original_amount != null ? Number(r.original_amount) : null,
    admin_edited_at: (r.admin_edited_at as string | null) ?? null,
    admin_edit_reason: (r.admin_edit_reason as string | null) ?? null,
  }));

  const vouchersCollected = (voucherRes.data ?? []).map((r) => ({
    id: r.id as string,
    ride_date: r.ride_date as string,
    collected_on: String(r.collected_at ?? r.ride_date).slice(0, 10),
    vehicle: plateOf(r.vehicles),
    payer:
      relName(r.payers) ??
      ((r.payer_name as string | null)?.trim() || null),
    reference: (r.reference as string | null) ?? null,
    route: (r.route as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    amount: Number(r.amount),
    original_amount: r.original_amount != null ? Number(r.original_amount) : null,
    admin_edited_at: (r.admin_edited_at as string | null) ?? null,
    admin_edit_reason: (r.admin_edit_reason as string | null) ?? null,
  }));

  const expensesPaid = (expRes.data ?? []).map((e) => ({
    id: e.id as string,
    date: e.expense_date as string,
    created_at: e.created_at as string | null,
    vehicle: plateOf(e.vehicles),
    category: e.category as string,
    description: (e.description as string | null) ?? null,
    allocation: (e.allocation as string | null) ?? null,
    payment_method: (e.payment_method as string | null) ?? null,
    receipt: (e.receipt_image_url as string | null) ?? null,
    amount: Number(e.amount),
    original_amount: e.original_amount != null ? Number(e.original_amount) : null,
    admin_edited_at: (e.admin_edited_at as string | null) ?? null,
    admin_edit_reason: (e.admin_edit_reason as string | null) ?? null,
    from: (e.payment_method === 'Cash' ? 'cash in hand' : 'own money') as
      | 'cash in hand'
      | 'own money',
  }));

  const handovers = (handRes.data ?? []).map((h) => ({
    date: h.handover_date as string,
    amount: Number(h.amount),
    status: h.status as 'submitted' | 'confirmed' | 'disputed',
    method: String(h.method ?? 'cash'),
    reference: (h.reference as string | null) ?? null,
    admin_note: (h.admin_note as string | null) ?? null,
  }));

  const cashSum = round2(cashRides.reduce((s, r) => s + r.amount, 0));
  const vSum = round2(vouchersCollected.reduce((s, v) => s + v.amount, 0));
  const expSum = round2(expensesPaid.reduce((s, e) => s + e.amount, 0));
  const handConfirmed = round2(
    handovers.filter((h) => h.status === 'confirmed').reduce((s, h) => s + h.amount, 0)
  );
  const handSubmitted = handovers.filter((h) => h.status === 'submitted');
  const handSubmittedSum = round2(handSubmitted.reduce((s, h) => s + h.amount, 0));
  const handDisputedSum = round2(
    handovers.filter((h) => h.status === 'disputed').reduce((s, h) => s + h.amount, 0)
  );
  const payouts = (payoutRes.data ?? []).map((p) => ({
    id: p.id as string,
    date: p.payout_date as string,
    amount: Number(p.amount),
    payout_type: String(p.payout_type),
    method: String(p.method),
    reference: (p.reference as string | null) ?? null,
    notes: (p.notes as string | null) ?? null,
    driver_ack_status: String(p.driver_ack_status ?? 'recorded'),
    driver_ack_at: (p.driver_ack_at as string | null) ?? null,
    driver_ack_note: (p.driver_ack_note as string | null) ?? null,
  }));
  const payoutsPaid = round2(payouts.reduce((s, p) => s + p.amount, 0));

  const livePay = round2(livePayLines.reduce((s, l) => s + l.amount, 0));
  const closingBalance = round2(cashSum + vSum - expSum - handConfirmed + payoutsPaid);

  return {
    settlement: {
      driver_id: driverId,
      driver_name: drvRes.data.name,
      driver_status: drvRes.data.status,
      period_start: from,
      period_end: to,
      status: 'open',
      opening_balance: 0,
      cash_collected: cashSum,
      vouchers_collected: vSum,
      expenses_paid: expSum,
      driver_pay: 0,
      handovers_confirmed: handConfirmed,
      payouts_paid: payoutsPaid,
      closing_balance: closingBalance,
      handovers_submitted: handSubmittedSum,
      handovers_submitted_count: handSubmitted.length,
      handovers_disputed: handDisputedSum,
      pay_lines: [],
      blockers: [],
    },
    live_estimated_pay: livePay,
    employment: (empRes.data ?? []).map((e) => ({
      joined_on: String(e.joined_on),
      last_working_day: (e.last_working_day as string | null) ?? null,
      left_on: (e.left_on as string | null) ?? null,
      leave_reason: (e.leave_reason as string | null) ?? null,
    })),
    assignments: (assignRes.data ?? []).map((a) => ({
      vehicle: plateOf(a.vehicles) ?? '',
      from: String(a.assigned_from),
      to: (a.assigned_to as string | null) ?? null,
    })),
    cash_rides: cashRides,
    vouchers_collected: vouchersCollected,
    expenses_paid: expensesPaid,
    handovers,
    payouts,
  };
}
