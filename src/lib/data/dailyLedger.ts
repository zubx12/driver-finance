import type { CsvCell } from '@/lib/csv';
import type { DateRange } from '@/lib/dates';

export interface RangeRide {
  id: string;
  ride_date: string;
  amount: number;
  payment_method: string;
  payment_status?: string | null;
  payer_name?: string | null;
  vehicle_plate?: string | null;
  driver_name?: string | null;
  driver_code?: string | null;
  reference?: string | null;
  route?: string | null;
  notes?: string | null;
  original_amount?: number | null;
  admin_edited_at?: string | null;
  admin_edit_reason?: string | null;
}

export interface RangeExpense {
  id: string;
  expense_date: string;
  amount: number;
  category: string;
  payment_method?: string | null;
  paid_by?: string | null;
  allocation?: string | null;
  vehicle_plate?: string | null;
  driver_name?: string | null;
  description?: string | null;
  receipt_image_url?: string | null;
  original_amount?: number | null;
  admin_edited_at?: string | null;
  admin_edit_reason?: string | null;
}

export interface DriverRangeSummary {
  rides_count: number;
  cash_rides: number;
  voucher_rides: number;
  total_revenue: number;
  cash_revenue: number;
  voucher_revenue: number;
  other_revenue?: number;
  vouchers_outstanding: number;
  expenses_total: number;
  expenses_paid_by_driver: number;
  handovers_confirmed: number;
}

export interface VehicleRangeSummary {
  rides_count: number;
  cash_rides: number;
  voucher_rides: number;
  total_revenue: number;
  cash_revenue: number;
  voucher_revenue: number;
  other_revenue?: number;
  vouchers_outstanding: number;
  expenses_total: number;
  net_revenue: number;
}

export interface DriverLiveBalance {
  driver_id: string;
  as_of: string;
  last_closed_month: string | null;
  unclosed_from: string | null;
  opening_balance: number;
  cash_collected: number;
  vouchers_collected: number;
  office_voucher_revenue?: number;
  total_net_revenue?: number;
  expenses_paid: number;
  driver_pay: number;
  estimated_pay?: number;
  current_month_estimated_pay?: number;
  total_driver_pay?: number;
  draft_driver_pay: number;
  handovers_confirmed: number;
  payouts_paid?: number;
  handovers_submitted_count: number;
  handovers_submitted: number;
  running_balance: number;
}

export interface DriverRangeRecords {
  start: string;
  end: string;
  summary: DriverRangeSummary;
  rides: RangeRide[];
  expenses: RangeExpense[];
}

export interface VehicleRangeRecords {
  start: string;
  end: string;
  vehicle: {
    id: string;
    make: string;
    model: string;
    year: number | null;
    plate_number: string;
    status: string;
  };
  summary: VehicleRangeSummary;
  rides: RangeRide[];
  expenses: RangeExpense[];
}

export interface DailyLedgerRow {
  sr: number;
  id: string;
  kind: 'ride' | 'expense';
  date: string;
  description: string;
  subtitle: string | null;
  cashRevenue: number;
  otherRevenue: number;
  vouchersByPayer: Record<string, number>;
  expenseAmount: number;
  remarks: string;
  paymentMethod?: string;
  paymentStatus?: string | null;
  payerName?: string | null;
  driverName?: string | null;
  driverCode?: string | null;
  receiptImageUrl?: string | null;
  originalAmount?: number | null;
  adminEditedAt?: string | null;
  adminEditReason?: string | null;
}

export interface BuildDailyLedgerOptions {
  omitDriverSubtitle?: boolean;
  shortVoucherLabels?: boolean;
}

export interface LedgerDriverSegment {
  key: string;
  driverName: string;
  driverCode: string | null;
  from: string;
  to: string;
  rides: RangeRide[];
  expenses: RangeExpense[];
}

export type VoucherPrintFilter = 'all' | 'outstanding' | 'collected';

export interface LedgerPrintConfig {
  includeCash: boolean;
  includeVouchers: boolean;
  includeExpenses: boolean;
  voucherStatus: VoucherPrintFilter;
  payerName: string; // 'all' or specific payer name
  selectedDrivers: string[] | null; // null = all drivers
  splitByDriver: boolean;
  showHeader: boolean;
  showSummaryStrip: boolean;
  showSubtitles: boolean;
  showRemarks: boolean;
  showSignatureBlock: boolean;
  orientation: 'portrait' | 'landscape';
}

export const DEFAULT_LEDGER_PRINT_CONFIG: LedgerPrintConfig = {
  includeCash: true,
  includeVouchers: true,
  includeExpenses: true,
  voucherStatus: 'all',
  payerName: 'all',
  selectedDrivers: null,
  splitByDriver: true,
  showHeader: true,
  showSummaryStrip: true,
  showSubtitles: true,
  showRemarks: true,
  showSignatureBlock: false,
  orientation: 'portrait',
};

export interface LedgerPrintPreset {
  id: 'full' | 'settlement' | 'vouchers' | 'compact';
  label: string;
  description: string;
  apply: (curr: LedgerPrintConfig) => LedgerPrintConfig;
}

export const LEDGER_PRINT_PRESETS: LedgerPrintPreset[] = [
  {
    id: 'full',
    label: 'Full Statement',
    description: 'All rides, V vouchers, expenses & header',
    apply: (curr) => ({
      ...DEFAULT_LEDGER_PRINT_CONFIG,
      selectedDrivers: curr.selectedDrivers,
      splitByDriver: curr.splitByDriver,
      orientation: curr.orientation,
    }),
  },
  {
    id: 'settlement',
    label: 'Cash & Expenses',
    description: 'Settlement sheet with signature lines',
    apply: (curr) => ({
      ...DEFAULT_LEDGER_PRINT_CONFIG,
      includeCash: true,
      includeVouchers: false,
      includeExpenses: true,
      showSignatureBlock: true,
      selectedDrivers: curr.selectedDrivers,
      splitByDriver: curr.splitByDriver,
      orientation: curr.orientation,
    }),
  },
  {
    id: 'vouchers',
    label: 'Vouchers Only (V)',
    description: 'Company voucher statement + signatures',
    apply: (curr) => ({
      ...DEFAULT_LEDGER_PRINT_CONFIG,
      includeCash: false,
      includeVouchers: true,
      includeExpenses: false,
      payerName: curr.payerName,
      voucherStatus: curr.voucherStatus,
      showSignatureBlock: true,
      selectedDrivers: curr.selectedDrivers,
      splitByDriver: curr.splitByDriver,
      orientation: curr.orientation,
    }),
  },
  {
    id: 'compact',
    label: 'Compact Table',
    description: 'Clean rows & totals only',
    apply: (curr) => ({
      ...DEFAULT_LEDGER_PRINT_CONFIG,
      showHeader: false,
      showSummaryStrip: false,
      showSubtitles: false,
      showRemarks: false,
      showSignatureBlock: false,
      selectedDrivers: curr.selectedDrivers,
      splitByDriver: curr.splitByDriver,
      orientation: 'portrait',
    }),
  },
];

export interface DailyLedgerModel {
  payerColumns: string[];
  hasOtherRevenue: boolean;
  rows: DailyLedgerRow[];
  totals: {
    cashRevenue: number;
    otherRevenue: number;
    vouchersByPayer: Record<string, number>;
    voucherTotal: number;
    expenseAmount: number;
    totalRevenue: number;
    netRevenue: number;
  };
}

/** True when the receipt_image_url points to a real uploaded Storage file (not admin-entry sentinel). */
export function hasUploadedReceipt(path?: string | null): boolean {
  return Boolean(path && !path.endsWith('/admin-entry'));
}

/** Formats YYYY-MM-DD as DD/MM/YYYY for daily accounting tables. */
export function formatLedgerDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Formats YYYY-MM-DD range nicely for headings, e.g. '01 Nov 2026 – 30 Nov 2026'. */
export function formatRangeLabel(start: string, end: string): string {
  const fmt = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

function payerColumnKey(ride: RangeRide): string {
  const name = ride.payer_name?.trim();
  return name ? name : 'Other';
}

const PAID_BY_LABELS: Record<string, string> = {
  driver: 'Paid by Driver',
  company: 'Paid by Company',
  office: 'Paid by Office',
};

function toMoneyNumber(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Builds a unified chronological ledger combining rides and expenses with
 * dynamic `<Payer> Voucher` columns (matching the corporate Excel/PDF ledger).
 */
export function buildDailyLedger(
  rides: RangeRide[],
  expenses: RangeExpense[],
  context: 'driver' | 'vehicle',
  options?: BuildDailyLedgerOptions
): DailyLedgerModel {
  const omitDriverSubtitle = options?.omitDriverSubtitle ?? false;
  const shortVoucherLabels = options?.shortVoucherLabels ?? false;
  const payerSet = new Set<string>();
  for (const r of rides) {
    if (r.payment_method === 'Voucher') {
      payerSet.add(payerColumnKey(r));
    }
  }
  const payerColumns = Array.from(payerSet).sort((a, b) => {
    if (a === 'Other') return 1;
    if (b === 'Other') return -1;
    return a.localeCompare(b);
  });

  type UnnumberedEntry = Omit<DailyLedgerRow, 'sr'> & { sortOrder: number };
  const entries: UnnumberedEntry[] = [];

  for (const r of rides) {
    const amount = toMoneyNumber(r.amount);
    const isCash = r.payment_method === 'Cash';
    const isVoucher = r.payment_method === 'Voucher';
    const isOther = !isCash && !isVoucher;
    const vouchersByPayer: Record<string, number> = {};
    for (const p of payerColumns) vouchersByPayer[p] = 0;
    if (isVoucher) {
      vouchersByPayer[payerColumnKey(r)] = amount;
    }

    const description =
      r.route?.trim() ||
      r.reference?.trim() ||
      (isCash
        ? 'Cash Ride'
        : isVoucher
          ? `${r.payer_name?.trim() || 'Voucher'} Ride`
          : `${r.payment_method} Ride`);

    const driverLabel =
      context === 'vehicle' && !omitDriverSubtitle
        ? [r.driver_name, r.driver_code ? `(${r.driver_code})` : null].filter(Boolean).join(' ') || null
        : null;
    const voucherPayerLabel = isVoucher && r.payer_name?.trim() ? r.payer_name.trim() : null;
    const refLabel = r.route?.trim() && r.reference?.trim() ? `Ref: ${r.reference.trim()}` : null;
    const noteLabel = r.notes?.trim() || null;
    const subtitle = [driverLabel, voucherPayerLabel, refLabel, noteLabel].filter(Boolean).join(' · ') || null;

    const voucherTag = shortVoucherLabels ? 'V' : 'Voucher';
    const remarks = isCash
      ? 'Cash'
      : isVoucher
        ? r.payment_status === 'Outstanding'
          ? `${voucherTag} · Outstanding`
          : r.payment_status === 'Collected'
            ? `${voucherTag} · Collected`
            : voucherTag
        : r.payment_method;

    entries.push({
      id: r.id,
      kind: 'ride',
      date: r.ride_date,
      sortOrder: 0,
      description,
      subtitle,
      cashRevenue: isCash ? amount : 0,
      otherRevenue: isOther ? amount : 0,
      vouchersByPayer,
      expenseAmount: 0,
      remarks,
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status ?? null,
      payerName: r.payer_name ?? null,
      driverName: r.driver_name ?? null,
      driverCode: r.driver_code ?? null,
      originalAmount: r.original_amount ?? null,
      adminEditedAt: r.admin_edited_at ?? null,
      adminEditReason: r.admin_edit_reason ?? null,
    });
  }

  for (const e of expenses) {
    const amount = toMoneyNumber(e.amount);
    const vouchersByPayer: Record<string, number> = {};
    for (const p of payerColumns) vouchersByPayer[p] = 0;

    const description = [e.category, e.description?.trim()].filter(Boolean).join(' — ') || 'Expense';
    const subtitle =
      context === 'vehicle' && !omitDriverSubtitle
        ? e.driver_name ?? null
        : e.allocation === 'Company'
          ? 'Company Cost'
          : null;

    const paidLabel = (e.paid_by && PAID_BY_LABELS[e.paid_by]) ?? 'Paid by Company';
    const remarks =
      e.allocation === 'Company'
        ? `${paidLabel} · Company`
        : e.allocation === 'Driver'
          ? `${paidLabel} · Driver`
          : paidLabel;

    entries.push({
      id: e.id,
      kind: 'expense',
      date: e.expense_date,
      sortOrder: 1,
      description,
      subtitle,
      cashRevenue: 0,
      otherRevenue: 0,
      vouchersByPayer,
      expenseAmount: amount,
      remarks,
      driverName: e.driver_name ?? null,
      receiptImageUrl: e.receipt_image_url ?? null,
      originalAmount: e.original_amount ?? null,
      adminEditedAt: e.admin_edited_at ?? null,
      adminEditReason: e.admin_edit_reason ?? null,
    });
  }

  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id.localeCompare(b.id);
  });

  const totalsVouchers: Record<string, number> = {};
  for (const p of payerColumns) totalsVouchers[p] = 0;

  let cashTotal = 0;
  let otherTotal = 0;
  let expenseTotal = 0;

  const rows: DailyLedgerRow[] = entries.map((entry, idx) => {
    cashTotal += entry.cashRevenue;
    otherTotal += entry.otherRevenue;
    expenseTotal += entry.expenseAmount;
    for (const p of payerColumns) {
      totalsVouchers[p] += entry.vouchersByPayer[p] ?? 0;
    }
    return {
      sr: idx + 1,
      id: entry.id,
      kind: entry.kind,
      date: entry.date,
      description: entry.description,
      subtitle: entry.subtitle,
      cashRevenue: entry.cashRevenue,
      otherRevenue: entry.otherRevenue,
      vouchersByPayer: entry.vouchersByPayer,
      expenseAmount: entry.expenseAmount,
      remarks: entry.remarks,
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      payerName: entry.payerName,
      driverName: entry.driverName,
      driverCode: entry.driverCode,
      receiptImageUrl: entry.receiptImageUrl,
      originalAmount: entry.originalAmount,
      adminEditedAt: entry.adminEditedAt,
      adminEditReason: entry.adminEditReason,
    };
  });

  const voucherTotal = Object.values(totalsVouchers).reduce((s, v) => s + v, 0);
  const totalRevenue = Math.round((cashTotal + voucherTotal + otherTotal) * 100) / 100;
  const roundedExpense = Math.round(expenseTotal * 100) / 100;

  return {
    payerColumns,
    hasOtherRevenue: otherTotal > 0,
    rows,
    totals: {
      cashRevenue: Math.round(cashTotal * 100) / 100,
      otherRevenue: Math.round(otherTotal * 100) / 100,
      vouchersByPayer: Object.fromEntries(
        Object.entries(totalsVouchers).map(([k, v]) => [k, Math.round(v * 100) / 100])
      ),
      voucherTotal: Math.round(voucherTotal * 100) / 100,
      expenseAmount: roundedExpense,
      totalRevenue,
      netRevenue: Math.round((totalRevenue - roundedExpense) * 100) / 100,
    },
  };
}

/**
 * Groups vehicle rides and expenses chronologically by driver so periods where
 * two drivers shared a vehicle (e.g. 15 days each) render as separate driver tables.
 */
export function groupRangeEntriesByDriver(
  rides: RangeRide[],
  expenses: RangeExpense[]
): LedgerDriverSegment[] {
  const map = new Map<string, LedgerDriverSegment>();

  const ensure = (nameRaw: string | null | undefined, code: string | null | undefined, d: string) => {
    const clean = nameRaw?.trim() || 'Unassigned / Office';
    const existing = map.get(clean);
    if (existing) {
      if (d < existing.from) existing.from = d;
      if (d > existing.to) existing.to = d;
      if (!existing.driverCode && code) existing.driverCode = code;
      return existing;
    }
    const created: LedgerDriverSegment = {
      key: clean,
      driverName: clean,
      driverCode: code ?? null,
      from: d,
      to: d,
      rides: [],
      expenses: [],
    };
    map.set(clean, created);
    return created;
  };

  for (const r of rides) {
    ensure(r.driver_name, r.driver_code, r.ride_date).rides.push(r);
  }
  for (const e of expenses) {
    ensure(e.driver_name, null, e.expense_date).expenses.push(e);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.from !== b.from) return a.from.localeCompare(b.from);
    return a.driverName.localeCompare(b.driverName);
  });
}

/** Filters rides, expenses, and recomputes summary stats for a custom LedgerPrintConfig. */
export function applyLedgerPrintConfig(
  rides: RangeRide[],
  expenses: RangeExpense[],
  config: LedgerPrintConfig
): {
  rides: RangeRide[];
  expenses: RangeExpense[];
  summary: {
    rides_count: number;
    cash_rides: number;
    voucher_rides: number;
    cash_revenue: number;
    voucher_revenue: number;
    other_revenue: number;
    total_revenue: number;
    expenses_total: number;
  };
} {
  const allowedDrivers =
    config.selectedDrivers && config.selectedDrivers.length > 0
      ? new Set(config.selectedDrivers)
      : null;

  const filteredRides = rides.filter((r) => {
    const dKey = r.driver_name?.trim() || 'Unassigned / Office';
    if (allowedDrivers && !allowedDrivers.has(dKey)) return false;

    const isCash = r.payment_method === 'Cash';
    const isVoucher = r.payment_method === 'Voucher';
    if (isCash) return config.includeCash;
    if (isVoucher) {
      if (!config.includeVouchers) return false;
      if (config.voucherStatus === 'outstanding' && r.payment_status !== 'Outstanding') {
        return false;
      }
      if (config.voucherStatus === 'collected' && r.payment_status !== 'Collected') {
        return false;
      }
      if (config.payerName !== 'all' && payerColumnKey(r) !== config.payerName) {
        return false;
      }
      return true;
    }
    return config.includeCash;
  });

  const filteredExpenses = config.includeExpenses
    ? expenses.filter((e) => {
        const dKey = e.driver_name?.trim() || 'Unassigned / Office';
        return !allowedDrivers || allowedDrivers.has(dKey);
      })
    : [];

  let cashRevenue = 0;
  let voucherRevenue = 0;
  let otherRevenue = 0;
  let cashRides = 0;
  let voucherRides = 0;

  for (const r of filteredRides) {
    const amt = toMoneyNumber(r.amount);
    if (r.payment_method === 'Cash') {
      cashRevenue += amt;
      cashRides += 1;
    } else if (r.payment_method === 'Voucher') {
      voucherRevenue += amt;
      voucherRides += 1;
    } else {
      otherRevenue += amt;
    }
  }

  let expensesTotal = 0;
  for (const e of filteredExpenses) {
    expensesTotal += toMoneyNumber(e.amount);
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const totalRevenue = r2(cashRevenue + voucherRevenue + otherRevenue);

  return {
    rides: filteredRides,
    expenses: filteredExpenses,
    summary: {
      rides_count: filteredRides.length,
      cash_rides: cashRides,
      voucher_rides: voucherRides,
      cash_revenue: r2(cashRevenue),
      voucher_revenue: r2(voucherRevenue),
      other_revenue: r2(otherRevenue),
      total_revenue: totalRevenue,
      expenses_total: r2(expensesTotal),
    },
  };
}

function buildLedgerCsvRows(
  entityLabel: string,
  range: DateRange,
  summary: {
    rides_count: number;
    total_revenue: number;
    cash_revenue: number;
    voucher_revenue: number;
    expenses_total: number;
  },
  ledger: DailyLedgerModel
): CsvCell[][] {
  const net = Math.round((Number(summary.total_revenue) - Number(summary.expenses_total)) * 100) / 100;
  const rows: CsvCell[][] = [
    [entityLabel],
    ['Period', `${range.start} to ${range.end}`],
    ['Bookings', summary.rides_count],
    ['Total Revenue (SAR)', summary.total_revenue],
    ['Cash Revenue (SAR)', summary.cash_revenue],
    ['Voucher Revenue (SAR)', summary.voucher_revenue],
    ['Total Expenses (SAR)', summary.expenses_total],
    ['Net Revenue (SAR)', net],
    [],
    [
      'Sr.',
      'Date',
      'Description',
      'Cash Revenue',
      ...ledger.payerColumns.map((p) => `${p} Voucher`),
      ...(ledger.hasOtherRevenue ? ['Card / Transfer'] : []),
      'Expense Amount',
      'Remarks',
    ],
  ];

  for (const row of ledger.rows) {
    const desc = row.subtitle ? `${row.description} (${row.subtitle})` : row.description;
    rows.push([
      row.sr,
      formatLedgerDate(row.date),
      desc,
      row.cashRevenue || '',
      ...ledger.payerColumns.map((p) => row.vouchersByPayer[p] || ''),
      ...(ledger.hasOtherRevenue ? [row.otherRevenue || ''] : []),
      row.expenseAmount || '',
      row.remarks,
    ]);
  }

  rows.push([
    '',
    '',
    'TOTAL',
    ledger.totals.cashRevenue,
    ...ledger.payerColumns.map((p) => ledger.totals.vouchersByPayer[p] ?? 0),
    ...(ledger.hasOtherRevenue ? [ledger.totals.otherRevenue] : []),
    ledger.totals.expenseAmount,
    `Net SAR ${ledger.totals.netRevenue}`,
  ]);

  return rows;
}

export function driverRangeCsv(
  driverLabel: string,
  range: DateRange,
  records: DriverRangeRecords
): CsvCell[][] {
  const ledger = buildDailyLedger(records.rides, records.expenses, 'driver');
  return buildLedgerCsvRows(`Driver Ledger — ${driverLabel}`, range, records.summary, ledger);
}

export function vehicleRangeCsv(
  vehicleLabel: string,
  range: DateRange,
  records: VehicleRangeRecords
): CsvCell[][] {
  const ledger = buildDailyLedger(records.rides, records.expenses, 'vehicle');
  return buildLedgerCsvRows(`Vehicle Ledger — ${vehicleLabel}`, range, records.summary, ledger);
}

export interface VoucherLedgerRow {
  sr: number;
  id: string;
  date: string;
  payer: string;
  reference: string;
  driverName: string | null;
  vehiclePlate: string | null;
  amount: number;
  status: string;
}

export interface VoucherLedgerModel {
  rows: VoucherLedgerRow[];
  byPayer: { payer: string; count: number; total: number; outstanding: number; collected: number }[];
  totals: {
    count: number;
    total: number;
    collected: number;
    outstanding: number;
  };
}

/**
 * Extracts only Voucher rides ordered chronologically and aggregates
 * Collected vs Outstanding totals overall and per payer.
 */
export function buildVoucherLedger(rides: RangeRide[]): VoucherLedgerModel {
  const vouchers = rides
    .filter((r) => r.payment_method === 'Voucher')
    .slice()
    .sort((a, b) => {
      if (a.ride_date !== b.ride_date) return a.ride_date.localeCompare(b.ride_date);
      return a.id.localeCompare(b.id);
    });

  const payerMap = new Map<
    string,
    { payer: string; count: number; total: number; collected: number; outstanding: number }
  >();

  let total = 0;
  let collected = 0;
  let outstanding = 0;

  const rows: VoucherLedgerRow[] = vouchers.map((r, idx) => {
    const amount = toMoneyNumber(r.amount);
    const payer = r.payer_name?.trim() || 'Other';
    const status = r.payment_status === 'Collected' ? 'Collected' : 'Outstanding';

    total += amount;
    if (status === 'Collected') collected += amount;
    else outstanding += amount;

    const existing = payerMap.get(payer) ?? {
      payer,
      count: 0,
      total: 0,
      collected: 0,
      outstanding: 0,
    };
    existing.count += 1;
    existing.total += amount;
    if (status === 'Collected') existing.collected += amount;
    else existing.outstanding += amount;
    payerMap.set(payer, existing);

    return {
      sr: idx + 1,
      id: r.id,
      date: r.ride_date,
      payer,
      reference: [r.route?.trim(), r.reference?.trim()].filter(Boolean).join(' · ') || `${payer} Voucher`,
      driverName: r.driver_name ?? null,
      vehiclePlate: r.vehicle_plate ?? null,
      amount,
      status,
    };
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;

  return {
    rows,
    byPayer: Array.from(payerMap.values())
      .map((p) => ({
        ...p,
        total: round2(p.total),
        collected: round2(p.collected),
        outstanding: round2(p.outstanding),
      }))
      .sort((a, b) => b.total - a.total),
    totals: {
      count: rows.length,
      total: round2(total),
      collected: round2(collected),
      outstanding: round2(outstanding),
    },
  };
}

export function vouchersRangeCsv(
  title: string,
  range: DateRange,
  rides: RangeRide[]
): CsvCell[][] {
  const model = buildVoucherLedger(rides);
  const rows: CsvCell[][] = [
    [title],
    ['Period', `${range.start} to ${range.end}`],
    ['Total Vouchers', model.totals.count],
    ['Total Amount (SAR)', model.totals.total],
    ['Collected (SAR)', model.totals.collected],
    ['Outstanding (SAR)', model.totals.outstanding],
    [],
    ['Sr.', 'Date', 'Payer', 'Reference / Route', 'Driver', 'Vehicle', 'Amount (SAR)', 'Status'],
  ];

  for (const r of model.rows) {
    rows.push([
      r.sr,
      formatLedgerDate(r.date),
      r.payer,
      r.reference,
      r.driverName ?? '',
      r.vehiclePlate ?? '',
      r.amount,
      r.status,
    ]);
  }

  rows.push([
    '',
    '',
    'TOTAL',
    `${model.totals.count} vouchers`,
    '',
    '',
    model.totals.total,
    `Outstanding SAR ${model.totals.outstanding}`,
  ]);

  return rows;
}
