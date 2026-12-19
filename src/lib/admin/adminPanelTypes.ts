export type OverviewPeriod = 'this_week' | 'this_month' | 'last_month';

export interface OverviewKpis {
  totalRevenue: number;
  totalExpenses: number;
  beforeDriverPay: number;
  activeDrivers: number;
}

export interface OverviewDashboardData {
  period: OverviewPeriod;
  kpis: OverviewKpis;
  chartData: { date: string; revenue: number; expenses: number }[];
  range: { start: string; end: string };
}

export type HandoverStatus = 'submitted' | 'confirmed' | 'disputed';
export type HandoverFilter = HandoverStatus | 'all';

export interface HandoverRow {
  id: string;
  driver_id: string;
  amount: number;
  handover_date: string;
  method: 'cash' | 'bank_transfer';
  handed_to: string | null;
  reference: string | null;
  notes: string | null;
  status: HandoverStatus;
  admin_note: string | null;
  drivers: { name: string } | null;
  vehicles: { plate_number: string } | null;
}

export interface HandoversPageResult {
  data: HandoverRow[];
  total: number;
  totalAmount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type ExpenseReviewStatus = 'unreviewed' | 'company_cost' | 'charged';
export type ExpenseReviewFilter = ExpenseReviewStatus | 'all';

export interface SlimVehicleOption {
  id: string;
  make: string;
  model: string;
  plate_number: string;
}

export interface ExpenseReviewRow {
  id: string;
  expense_date: string;
  amount: number;
  category: string;
  description: string | null;
  allocation: 'Driver' | 'Company';
  review_status: ExpenseReviewStatus;
  charged_vehicle_id: string | null;
  receipt_image_url: string;
  drivers: { name: string; vehicle_id: string | null } | null;
}

export interface ExpenseReviewPageResult {
  data: ExpenseReviewRow[];
  total: number;
  totalAmount: number;
  page: number;
  limit: number;
  totalPages: number;
  vehicles?: SlimVehicleOption[];
}

export interface CorrectionRequestRow {
  id: string;
  driver_id: string;
  record_type: 'ride' | 'expense';
  record_id: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  resolution: 'edited' | 'adjusted' | 'rejected' | null;
  applied_values: { amount_before: number; amount_after: number; date_before: string; date_after: string } | null;
  admin_note: string | null;
  created_at: string;
  resolved_at: string | null;
  drivers: { name: string } | null;
}

export interface CorrectionEntry {
  amount: number;
  date: string;
  vehicleId: string | null;
  detail: string;
}

export interface CorrectionPaidPeriod {
  vehicle_id: string;
  period_start: string;
  period_end: string;
}

export interface CorrectionsDataResult {
  requests: CorrectionRequestRow[];
  entries: Record<string, CorrectionEntry>;
  paid: CorrectionPaidPeriod[];
  resolvedTotal: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type VoucherStatusFilter = 'outstanding' | 'collected' | 'all';

export interface VoucherRideItem {
  id: string;
  ride_date: string;
  amount: number;
  reference: string | null;
  route?: string | null;
  payment_status: string;
  collection_mode?: string | null;
  payer_id: string | null;
  payer_name: string;
  driver_id: string;
  driver_name: string;
  vehicle_id: string;
  vehicle_plate: string;
  vehicle_make: string;
  vehicle_model: string;
}

export interface OutstandingPayerGroup {
  payer_id: string;
  payer_name: string;
  total: number;
  count: number;
  rides: VoucherRideItem[];
}

export interface OutstandingVehicleGroup {
  vehicle_id: string;
  vehicle_plate: string;
  vehicle_name: string;
  total: number;
  count: number;
  driver_name: string;
}

export interface OutstandingVouchersResult {
  rides: VoucherRideItem[];
  byPayer: OutstandingPayerGroup[];
  byVehicle: OutstandingVehicleGroup[];
  total: number;
  count: number;
}

export type DailyTrxType = 'All' | 'Ride' | 'Expense';

export interface DailyTransactionItem {
  id: string;
  rawId: string;
  type: 'Ride' | 'Expense';
  driverName: string;
  vehiclePlate: string;
  amount: number;
  detail: string;
  date: string;
  receipt_image_url?: string;
}

export interface DailyEntriesPageResult {
  data: DailyTransactionItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReportSelectOption {
  id: string;
  label: string;
}

export interface ReportsOptionsData {
  vehicles: ReportSelectOption[];
  drivers: ReportSelectOption[];
}

export interface DriverDetailProfile {
  driver: {
    id: string;
    driver_code: string;
    name: string;
    username: string | null;
    phone: string | null;
    iqama_number: string | null;
    iqama_expiry: string | null;
    agreement_notes: string | null;
    agreement_version: number | null;
    agreement_accepted_at: string | null;
    agreement_accepted_version: number | null;
    status: string;
    vehicle_id: string | null;
    created_at: string | null;
    last_activity: string | null;
  };
  vehicle: {
    id: string;
    make: string;
    model: string;
    plate_number: string;
    year: number | null;
    since: string | null;
  } | null;
  driverCompensation: {
    compensation_type: 'commission' | 'fixed_salary';
    commission_percentage: number | null;
    fixed_salary_amount: number | null;
    bonus_rate: number | null;
    effective_from: string;
    effective_to: string | null;
  } | null;
  balance: { carried_forward: number; period_start: string } | null;
}

