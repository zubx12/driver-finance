import { addDays, monthOf, previousMonth, riyadhToday } from '@/lib/dates';
import { createClient as createServerSupabase } from '@/lib/supabase/server';
import {
  DEFAULT_FLEET_PAGE_LIMIT,
  getServiceAdmin,
  sanitizeSearch,
} from '@/lib/admin/fleetQueries';
import type {
  CorrectionEntry,
  CorrectionPaidPeriod,
  CorrectionRequestRow,
  CorrectionsDataResult,
  DailyEntriesPageResult,
  DailyTransactionItem,
  DailyTrxType,
  DriverDetailProfile,
  ExpenseReviewFilter,
  ExpenseReviewPageResult,
  ExpenseReviewRow,
  HandoverFilter,
  HandoverRow,
  HandoversPageResult,
  OutstandingPayerGroup,
  OutstandingVehicleGroup,
  OutstandingVouchersResult,
  OverviewDashboardData,
  OverviewPeriod,
  ReportsOptionsData,
  SlimVehicleOption,
  VoucherRideItem,
  VoucherStatusFilter,
} from '@/lib/admin/adminPanelTypes';
import type { AuditRow } from '@/components/admin/AuditEntry';

export const DEFAULT_ADMIN_PAGE_LIMIT = DEFAULT_FLEET_PAGE_LIMIT;

function clampLimit(raw?: number, fallback = DEFAULT_ADMIN_PAGE_LIMIT): number {
  return Math.max(1, Math.min(200, raw ?? fallback));
}

function periodRange(p: OverviewPeriod, today: string) {
  switch (p) {
    case 'this_week':
      return { start: addDays(today, -6), end: today };
    case 'this_month':
      return { start: monthOf(today).start, end: today };
    case 'last_month':
      return previousMonth(today);
  }
}

interface PeriodFinancialsRow {
  vehicle_id: string;
  total_revenue: number;
  total_expenses: number;
  net_revenue: number;
}

interface DailyTotalRow {
  summary_date: string;
  total_revenue: number;
  total_expenses: number;
}

export async function fetchOverviewDashboard(
  period: OverviewPeriod = 'this_month'
): Promise<OverviewDashboardData> {
  const admin = getServiceAdmin();
  const supabase = await createServerSupabase();
  const today = riyadhToday();
  const range = periodRange(period, today);

  const [financialsRes, activeCountRes, dailyRes] = await Promise.all([
    supabase.rpc('get_period_financials', { p_start: range.start, p_end: range.end }),
    admin.from('drivers').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'Active'),
    supabase.rpc('get_daily_totals', { p_start: range.start, p_end: range.end }),
  ]);

  if (financialsRes.error) throw new Error(financialsRes.error.message);
  if (activeCountRes.error) throw new Error(activeCountRes.error.message);
  if (dailyRes.error) throw new Error(dailyRes.error.message);

  const vehicleRows = (financialsRes.data ?? []) as PeriodFinancialsRow[];
  const dailyRows = (dailyRes.data ?? []) as DailyTotalRow[];

  const byDate = new Map(
    dailyRows.map((d) => [
      d.summary_date,
      {
        revenue: Number(d.total_revenue),
        expenses: Number(d.total_expenses),
      },
    ])
  );

  const chartData: OverviewDashboardData['chartData'] = [];
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
    const row = byDate.get(d);
    chartData.push({
      date: new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
      revenue: row?.revenue ?? 0,
      expenses: row?.expenses ?? 0,
    });
  }

  return {
    period,
    kpis: {
      totalRevenue: vehicleRows.reduce((s, r) => s + Number(r.total_revenue), 0),
      totalExpenses: vehicleRows.reduce((s, r) => s + Number(r.total_expenses), 0),
      beforeDriverPay: vehicleRows.reduce((s, r) => s + Number(r.net_revenue), 0),
      activeDrivers: activeCountRes.count ?? 0,
    },
    chartData,
    range,
  };
}

export async function fetchHandoversPage(opts: {
  filter?: HandoverFilter;
  page?: number;
  limit?: number;
}): Promise<HandoversPageResult> {
  const admin = getServiceAdmin();
  const filter: HandoverFilter = opts.filter ?? 'submitted';
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(opts.limit);
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let query = admin
    .from('cash_handovers')
    .select(
      'id, driver_id, amount, handover_date, method, handed_to, reference, notes, status, admin_note, drivers(name), vehicles(plate_number)',
      { count: 'exact' }
    )
    .order('handover_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filter !== 'all') {
    query = query.eq('status', filter);
  }

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as HandoverRow[];
  const total = count ?? rows.length;
  return {
    data: rows,
    total,
    totalAmount: rows.reduce((s, r) => s + Number(r.amount), 0),
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function fetchExpensesReviewPage(opts: {
  filter?: ExpenseReviewFilter;
  page?: number;
  limit?: number;
  includeVehicles?: boolean;
}): Promise<ExpenseReviewPageResult> {
  const admin = getServiceAdmin();
  const filter: ExpenseReviewFilter = opts.filter ?? 'unreviewed';
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(opts.limit);
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let expQuery = admin
    .from('expenses')
    .select(
      'id, expense_date, amount, category, description, allocation, review_status, charged_vehicle_id, receipt_image_url, drivers(name, vehicle_id)',
      { count: 'exact' }
    )
    .neq('allocation', 'Vehicle')
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filter !== 'all') {
    expQuery = expQuery.eq('review_status', filter);
  }

  const [expRes, vehRes] = await Promise.all([
    expQuery,
    opts.includeVehicles
      ? admin
          .from('vehicles')
          .select('id, make, model, plate_number')
          .order('make')
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (expRes.error) throw new Error(expRes.error.message);
  if (vehRes.error) throw new Error(vehRes.error.message);

  const rows = (expRes.data ?? []) as unknown as ExpenseReviewRow[];
  const total = expRes.count ?? rows.length;

  const result: ExpenseReviewPageResult = {
    data: rows,
    total,
    totalAmount: rows.reduce((s, r) => s + Number(r.amount), 0),
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };

  if (vehRes.data) {
    result.vehicles = vehRes.data as SlimVehicleOption[];
  }

  return result;
}

export async function fetchCorrectionsData(opts?: {
  page?: number;
  limit?: number;
}): Promise<CorrectionsDataResult> {
  const admin = getServiceAdmin();
  const page = Math.max(1, opts?.page ?? 1);
  const limit = clampLimit(opts?.limit);
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  // Always load all pending requests (typically a small active queue) plus the
  // requested page of resolved requests so historical review stays fast.
  const [pendingRes, resolvedRes] = await Promise.all([
    admin
      .from('correction_requests')
      .select(
        'id, driver_id, record_type, record_id, reason, status, resolution, applied_values, admin_note, created_at, resolved_at, drivers(name)'
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(100),
    admin
      .from('correction_requests')
      .select(
        'id, driver_id, record_type, record_id, reason, status, resolution, applied_values, admin_note, created_at, resolved_at, drivers(name)',
        { count: 'exact' }
      )
      .neq('status', 'pending')
      .order('created_at', { ascending: false })
      .range(from, to),
  ]);

  if (pendingRes.error) throw new Error(pendingRes.error.message);
  if (resolvedRes.error) throw new Error(resolvedRes.error.message);

  const pending = (pendingRes.data ?? []) as unknown as CorrectionRequestRow[];
  const resolved = (resolvedRes.data ?? []) as unknown as CorrectionRequestRow[];
  const requests = [...pending, ...resolved];
  const resolvedTotal = resolvedRes.count ?? resolved.length;

  const rideIds = pending.filter((r) => r.record_type === 'ride').map((r) => r.record_id);
  const expenseIds = pending.filter((r) => r.record_type === 'expense').map((r) => r.record_id);

  const [ridesRes, expensesRes] = await Promise.all([
    rideIds.length
      ? admin
          .from('rides')
          .select('id, amount, ride_date, vehicle_id, payment_method, vehicles(plate_number)')
          .in('id', rideIds)
      : Promise.resolve({ data: [], error: null }),
    expenseIds.length
      ? admin
          .from('expenses')
          .select('id, amount, expense_date, vehicle_id, charged_vehicle_id, category, allocation')
          .in('id', expenseIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (ridesRes.error) throw new Error(ridesRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);

  const entries: Record<string, CorrectionEntry> = {};
  for (const r of (ridesRes.data ?? []) as unknown as {
    id: string;
    amount: number;
    ride_date: string;
    vehicle_id: string;
    payment_method: string;
    vehicles: { plate_number: string } | null;
  }[]) {
    entries[r.id] = {
      amount: Number(r.amount),
      date: r.ride_date,
      vehicleId: r.vehicle_id,
      detail: `${r.payment_method} ride · ${r.vehicles?.plate_number ?? ''}`,
    };
  }
  for (const e of (expensesRes.data ?? []) as {
    id: string;
    amount: number;
    expense_date: string;
    vehicle_id: string | null;
    charged_vehicle_id: string | null;
    category: string;
    allocation: string;
  }[]) {
    entries[e.id] = {
      amount: Number(e.amount),
      date: e.expense_date,
      vehicleId: e.vehicle_id ?? e.charged_vehicle_id,
      detail: `${e.category} expense (${e.allocation})`,
    };
  }

  const vehicleIds = [...new Set(Object.values(entries).map((e) => e.vehicleId).filter(Boolean))] as string[];
  const paidRes = vehicleIds.length
    ? await admin
        .from('salary_calculations')
        .select('vehicle_id, period_start, period_end')
        .eq('status', 'finalized')
        .in('vehicle_id', vehicleIds)
    : { data: [], error: null };

  if (paidRes.error) throw new Error(paidRes.error.message);

  return {
    requests,
    entries,
    paid: (paidRes.data ?? []) as CorrectionPaidPeriod[],
    resolvedTotal,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(resolvedTotal / limit)),
  };
}

interface RawVoucherRideQueryRow {
  id: string;
  ride_date: string;
  amount: number;
  reference: string | null;
  route: string | null;
  payment_status: string;
  collection_mode: string | null;
  payer_id: string | null;
  payer_name: string | null;
  driver_id: string;
  vehicle_id: string;
  drivers: { name: string } | null;
  vehicles: { plate_number: string; make: string; model: string } | null;
  payers: { name: string } | null;
}

export async function fetchOutstandingVouchers(opts?: {
  status?: VoucherStatusFilter;
  from?: string | null;
  to?: string | null;
}): Promise<OutstandingVouchersResult> {
  const admin = getServiceAdmin();
  const statusParam: VoucherStatusFilter = opts?.status ?? 'outstanding';
  const from = opts?.from ?? null;
  const to = opts?.to ?? null;

  let query = admin
    .from('rides')
    .select(
      'id, ride_date, amount, reference, route, payment_status, collection_mode, payer_id, payer_name, driver_id, vehicle_id, drivers(name), vehicles(plate_number, make, model), payers(name)'
    )
    .eq('payment_method', 'Voucher')
    .order('ride_date', { ascending: true });

  if (statusParam === 'outstanding') {
    query = query.eq('payment_status', 'Outstanding');
  } else if (statusParam === 'collected') {
    query = query.eq('payment_status', 'Collected');
  }

  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    query = query.gte('ride_date', from);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    query = query.lte('ride_date', to);
  }

  const { data: rides, error } = await query;
  if (error) throw new Error(error.message);

  const items: VoucherRideItem[] = ((rides ?? []) as unknown as RawVoucherRideQueryRow[]).map(
    (r) => ({
      id: r.id,
      ride_date: r.ride_date,
      amount: Number(r.amount),
      reference: r.reference,
      route: r.route ?? null,
      payment_status: r.payment_status,
      collection_mode: r.collection_mode ?? null,
      payer_id: r.payer_id,
      payer_name: r.payers?.name ?? (r.payer_name?.trim() || 'Unknown Payer'),
      driver_id: r.driver_id,
      driver_name: r.drivers?.name ?? 'Unknown',
      vehicle_id: r.vehicle_id,
      vehicle_plate: r.vehicles?.plate_number ?? '',
      vehicle_make: r.vehicles?.make ?? '',
      vehicle_model: r.vehicles?.model ?? '',
    })
  );

  const byPayer: Record<string, OutstandingPayerGroup> = {};
  for (const item of items) {
    const key =
      item.payer_id ||
      (item.payer_name !== 'Unknown Payer'
        ? `name:${item.payer_name.toLowerCase()}`
        : 'no-payer');
    if (!byPayer[key]) {
      byPayer[key] = {
        payer_id: key,
        payer_name: item.payer_name,
        total: 0,
        count: 0,
        rides: [],
      };
    }
    byPayer[key].total += item.amount;
    byPayer[key].count += 1;
    byPayer[key].rides.push(item);
  }

  const byVehicle: Record<string, OutstandingVehicleGroup> = {};
  for (const item of items) {
    const key = item.vehicle_id;
    if (!byVehicle[key]) {
      byVehicle[key] = {
        vehicle_id: key,
        vehicle_plate: item.vehicle_plate,
        vehicle_name: `${item.vehicle_make} ${item.vehicle_model}`.trim(),
        total: 0,
        count: 0,
        driver_name: item.driver_name,
      };
    }
    byVehicle[key].total += item.amount;
    byVehicle[key].count += 1;
  }

  return {
    rides: items,
    byPayer: Object.values(byPayer).sort((a, b) => b.total - a.total),
    byVehicle: Object.values(byVehicle).sort((a, b) => b.total - a.total),
    total: items.reduce((s, r) => s + r.amount, 0),
    count: items.length,
  };
}

interface RawDailyRideRow {
  id: string;
  amount: number;
  payment_method: string;
  ride_date: string;
  created_at: string;
  drivers: { name: string } | null;
  vehicles: { plate_number: string } | null;
}

interface RawDailyExpenseRow {
  id: string;
  amount: number;
  category: string;
  expense_date: string;
  created_at: string;
  receipt_image_url?: string;
  drivers: { name: string } | null;
  vehicles: { plate_number: string } | null;
}

export async function fetchDailyEntriesPage(opts: {
  filter?: DailyTrxType;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<DailyEntriesPageResult> {
  const admin = getServiceAdmin();
  const filter: DailyTrxType = opts.filter ?? 'All';
  const search = sanitizeSearch(opts.search ?? '');
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(opts.limit);
  const offset = (page - 1) * limit;
  const monthStart = monthOf(riyadhToday()).start;

  let matchingDriverIds: string[] | null = null;
  if (search) {
    const { data: matchedDrivers, error: driverErr } = await admin
      .from('drivers')
      .select('id')
      .ilike('name', `%${search}%`)
      .limit(100);
    if (driverErr) throw new Error(driverErr.message);
    matchingDriverIds = (matchedDrivers ?? []).map((d) => d.id as string);
    if (matchingDriverIds.length === 0) {
      return { data: [], total: 0, page, limit, totalPages: 1 };
    }
  }

  const runRides = filter === 'All' || filter === 'Ride';
  const runExpenses = filter === 'All' || filter === 'Expense';

  const ridesPromise = runRides
    ? (() => {
        let q = admin
          .from('rides')
          .select(
            'id, amount, payment_method, ride_date, created_at, drivers(name), vehicles(plate_number)',
            { count: 'exact' }
          )
          .gte('ride_date', monthStart)
          .order('ride_date', { ascending: false })
          .order('created_at', { ascending: false });
        if (matchingDriverIds) q = q.in('driver_id', matchingDriverIds);
        return filter === 'Ride' ? q.range(offset, offset + limit - 1) : q.limit(offset + limit);
      })()
    : Promise.resolve({ data: [], count: 0, error: null });

  const expensesPromise = runExpenses
    ? (() => {
        let q = admin
          .from('expenses')
          .select(
            'id, amount, category, expense_date, created_at, receipt_image_url, drivers(name), vehicles!vehicle_id(plate_number)',
            { count: 'exact' }
          )
          .gte('expense_date', monthStart)
          .order('expense_date', { ascending: false })
          .order('created_at', { ascending: false });
        if (matchingDriverIds) q = q.in('driver_id', matchingDriverIds);
        return filter === 'Expense' ? q.range(offset, offset + limit - 1) : q.limit(offset + limit);
      })()
    : Promise.resolve({ data: [], count: 0, error: null });

  const [ridesRes, expensesRes] = await Promise.all([ridesPromise, expensesPromise]);
  if (ridesRes.error) throw new Error(ridesRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);

  const combined: { sortKey: string; item: DailyTransactionItem }[] = [
    ...((ridesRes.data ?? []) as unknown as RawDailyRideRow[]).map((r) => ({
      sortKey: `${r.ride_date}|${r.created_at}`,
      item: {
        id: 'RDE-' + r.id.slice(0, 6).toUpperCase(),
        rawId: r.id,
        type: 'Ride' as const,
        driverName: r.drivers?.name ?? 'Unknown',
        vehiclePlate: r.vehicles?.plate_number ?? '—',
        amount: Number(r.amount),
        detail: r.payment_method,
        date: r.ride_date,
      },
    })),
    ...((expensesRes.data ?? []) as unknown as RawDailyExpenseRow[]).map((e) => ({
      sortKey: `${e.expense_date}|${e.created_at}`,
      item: {
        id: 'EXP-' + e.id.slice(0, 6).toUpperCase(),
        rawId: e.id,
        type: 'Expense' as const,
        driverName: e.drivers?.name ?? 'Unknown',
        vehiclePlate: e.vehicles?.plate_number ?? '—',
        amount: Number(e.amount),
        detail: e.category,
        date: e.expense_date,
        receipt_image_url: e.receipt_image_url,
      },
    })),
  ];

  const data =
    filter === 'All'
      ? combined
          .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
          .slice(offset, offset + limit)
          .map((x) => x.item)
      : combined.map((x) => x.item);

  const total = (ridesRes.count ?? 0) + (expensesRes.count ?? 0);
  return {
    data,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function fetchReportsOptions(): Promise<ReportsOptionsData> {
  const admin = getServiceAdmin();
  const [vehRes, drvRes] = await Promise.all([
    admin.from('vehicles').select('id, plate_number, make, model').is('deleted_at', null).order('plate_number'),
    admin.from('drivers').select('id, name').is('deleted_at', null).order('name'),
  ]);
  if (vehRes.error) throw new Error(vehRes.error.message);
  if (drvRes.error) throw new Error(drvRes.error.message);

  return {
    vehicles: (vehRes.data ?? []).map((v) => ({
      id: v.id as string,
      label: `${v.plate_number} · ${v.make} ${v.model}`,
    })),
    drivers: (drvRes.data ?? []).map((d) => ({
      id: d.id as string,
      label: d.name as string,
    })),
  };
}

export async function fetchAuditLogPage(opts: {
  table?: string;
  record?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<{ rows: AuditRow[]; page: number; limit: number; total: number; totalPages: number }> {
  const supabase = await createServerSupabase();
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(opts.limit);
  const offset = (page - 1) * limit;

  const { data, error } = await supabase.rpc('get_audit_log', {
    p_table: opts.table || null,
    p_record_id: opts.record || null,
    p_from: opts.from || null,
    p_to: opts.to || null,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) throw new Error(error.message);
  const rows = (data ?? []) as AuditRow[];
  const total = rows[0]?.total_count ?? 0;
  return {
    rows,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function fetchRealtimeBootstrap() {
  const admin = getServiceAdmin();
  const supabase = await createServerSupabase();

  const [ridesRes, expensesRes, handoversRes, correctionsRes, corrCountRes, alertsRes, countsRes] =
    await Promise.all([
      admin
        .from('rides')
        .select('id, amount, ride_date, payment_method, created_at, drivers(name), vehicles(plate_number)')
        .order('created_at', { ascending: false })
        .limit(8),
      admin
        .from('expenses')
        .select('id, amount, category, expense_date, payment_method, created_at, drivers(name), vehicles!vehicle_id(plate_number)')
        .order('created_at', { ascending: false })
        .limit(8),
      admin
        .from('cash_handovers')
        .select('id, amount, handover_date, method, status, created_at, drivers(name)')
        .order('created_at', { ascending: false })
        .limit(6),
      admin
        .from('correction_requests')
        .select('id, record_type, reason, status, created_at, drivers(name)')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(6),
      admin.from('correction_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.rpc('get_admin_compliance_alerts'),
      supabase.rpc('get_admin_nav_counts'),
    ]);

  const rawAlerts = Array.isArray(alertsRes.data)
    ? (alertsRes.data as Array<Record<string, unknown>>)
    : [];
  const alertDriverIds = Array.from(
    new Set(
      rawAlerts
        .map((a) => (typeof a.driver_id === 'string' ? a.driver_id : ''))
        .filter(Boolean)
    )
  );

  let enrichedAlerts = rawAlerts;
  if (alertDriverIds.length > 0) {
    const [phonesRes, subsRes] = await Promise.all([
      admin.from('drivers').select('id, phone').in('id', alertDriverIds),
      admin.from('driver_push_subscriptions').select('driver_id').in('driver_id', alertDriverIds),
    ]);
    const phoneByDriver = new Map<string, string | null>();
    for (const d of (phonesRes.data ?? []) as Array<{ id: string; phone: string | null }>) {
      phoneByDriver.set(d.id, d.phone ?? null);
    }
    const pushDrivers = new Set<string>(
      ((subsRes.data ?? []) as Array<{ driver_id: string }>).map((s) => s.driver_id)
    );
    enrichedAlerts = rawAlerts.map((a) => {
      const id = typeof a.driver_id === 'string' ? a.driver_id : '';
      return {
        ...a,
        driver_phone: phoneByDriver.get(id) ?? null,
        has_push: pushDrivers.has(id),
      };
    });
  }

  return {
    rides: ridesRes.data ?? [],
    expenses: expensesRes.data ?? [],
    handovers: handoversRes.data ?? [],
    corrections: correctionsRes.data ?? [],
    pendingCorrectionCount: corrCountRes.count ?? 0,
    alerts: enrichedAlerts,
    counts: countsRes.error ? null : countsRes.data,
  };
}

export async function fetchDriverDetailBootstrap(opts: {
  driverId: string;
  month: string;
  start: string;
  end: string;
}): Promise<{
  profile: DriverDetailProfile;
  liveBalance: unknown;
  rangeRecords: unknown;
}> {
  const admin = getServiceAdmin();
  const supabase = await createServerSupabase();
  const { start: mStart, end: mEnd } = monthOf(`${opts.month}-01`);

  const [
    driverRes,
    lastRideRes,
    lastExpRes,
    lastHandRes,
    balanceRes,
    liveRes,
    rangeRes,
  ] = await Promise.all([
    admin
      .from('drivers')
      .select(
        'id, driver_code, name, username, phone, iqama_number, iqama_expiry, agreement_notes, agreement_version, agreement_accepted_at, agreement_accepted_version, status, vehicle_id, created_at'
      )
      .eq('id', opts.driverId)
      .single(),
    admin
      .from('rides')
      .select('created_at')
      .eq('driver_id', opts.driverId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('expenses')
      .select('created_at')
      .eq('driver_id', opts.driverId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('cash_handovers')
      .select('created_at')
      .eq('driver_id', opts.driverId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('driver_settlements')
      .select('carried_forward, period_start')
      .eq('driver_id', opts.driverId)
      .order('period_start', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc('get_driver_live_balance', { p_driver_id: opts.driverId }),
    supabase.rpc('get_driver_range_records', {
      p_driver_id: opts.driverId,
      p_start: opts.start,
      p_end: opts.end,
    }),
  ]);

  if (driverRes.error || !driverRes.data) {
    throw new Error(driverRes.error?.message ?? 'Driver not found');
  }
  if (rangeRes.error) {
    throw new Error(rangeRes.error.message);
  }

  const d = driverRes.data;
  const [vehRes, assignRes, compRes] = d.vehicle_id
    ? await Promise.all([
        admin
          .from('vehicles')
          .select('id, make, model, plate_number, year')
          .eq('id', d.vehicle_id)
          .maybeSingle(),
        admin
          .from('driver_vehicle_assignments')
          .select('assigned_from')
          .eq('driver_id', d.id)
          .eq('vehicle_id', d.vehicle_id)
          .is('assigned_to', null)
          .order('assigned_from', { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from('driver_compensation')
          .select(
            'compensation_type, commission_percentage, fixed_salary_amount, bonus_rate, effective_from, effective_to'
          )
          .eq('driver_id', d.id)
          .eq('vehicle_id', d.vehicle_id)
          .lte('effective_from', mEnd)
          .or(`effective_to.is.null,effective_to.gt.${mStart}`)
          .order('effective_from', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])
    : [{ data: null }, { data: null }, { data: null }];

  const activityTimes = [
    lastRideRes.data?.created_at,
    lastExpRes.data?.created_at,
    lastHandRes.data?.created_at,
  ].filter((t): t is string => Boolean(t));
  activityTimes.sort((a, b) => b.localeCompare(a));

  const profile: DriverDetailProfile = {
    driver: {
      ...d,
      last_activity: activityTimes[0] ?? null,
    },
    vehicle: vehRes.data
      ? {
          id: vehRes.data.id,
          make: vehRes.data.make,
          model: vehRes.data.model,
          plate_number: vehRes.data.plate_number,
          year: vehRes.data.year ?? null,
          since: assignRes.data?.assigned_from ?? null,
        }
      : null,
    driverCompensation:
      (compRes.data as DriverDetailProfile['driverCompensation']) ?? null,
    balance: balanceRes.data
      ? {
          carried_forward: Number(balanceRes.data.carried_forward),
          period_start: balanceRes.data.period_start,
        }
      : null,
  };

  return {
    profile,
    liveBalance: liveRes.error ? null : liveRes.data,
    rangeRecords: rangeRes.data,
  };
}

export async function fetchVehicleDetailBootstrap(opts: {
  vehicleId: string;
  start: string;
  end: string;
}): Promise<{
  records: unknown;
  assignedDriver: { id: string; name: string; username: string | null } | null;
}> {
  const admin = getServiceAdmin();
  const supabase = await createServerSupabase();

  const [rangeRes, driverRes] = await Promise.all([
    supabase.rpc('get_vehicle_range_records', {
      p_vehicle_id: opts.vehicleId,
      p_start: opts.start,
      p_end: opts.end,
    }),
    admin
      .from('drivers')
      .select('id, name, username')
      .is('deleted_at', null)
      .eq('vehicle_id', opts.vehicleId)
      .maybeSingle(),
  ]);

  if (rangeRes.error) {
    throw new Error(rangeRes.error.message);
  }

  return {
    records: rangeRes.data,
    assignedDriver: driverRes.error
      ? null
      : (driverRes.data as { id: string; name: string; username: string | null } | null) ?? null,
  };
}
