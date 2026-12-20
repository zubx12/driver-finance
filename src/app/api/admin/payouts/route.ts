import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';
import { riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import { sendPushToDriver } from '@/lib/push/sendDriverPush';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

interface PayoutInputItem {
  driverId: string;
  amount: number;
  payoutDate?: string;
  payoutType?: 'salary' | 'commission' | 'advance' | 'reimbursement' | 'final_clearance';
  method?: 'cash' | 'bank_transfer';
  reference?: string;
  notes?: string;
  periodMonth?: string;
}

export interface PayrollDriverRow {
  driverId: string;
  driverCode: string;
  name: string;
  phone: string | null;
  iqamaNumber: string | null;
  status: string;
  bankName: string | null;
  iban: string | null;
  accountHolderName: string | null;
  vehiclePlate: string | null;
  payTermsLabel: string;
  earnedPay: number;
  cashAndVouchers: number;
  expensesPaid: number;
  handoversConfirmed: number;
  payoutsPaid: number;
  runningBalance: number; // < 0 means company owes driver; > 0 means driver owes company
  pendingHandoversCount: number;
  pendingExpensesCount: number;
}

export async function GET() {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const admin = getServiceAdmin();
  const supabase = await createServerSupabase();

  const [driversRes, vehiclesRes, compsRes, pendingExpRes] = await Promise.all([
    admin
      .from('drivers')
      .select(
        'id, driver_code, name, phone, iqama_number, status, vehicle_id, bank_name, iban, account_holder_name'
      )
      .is('deleted_at', null)
      .neq('status', 'Left')
      .order('name'),
    admin.from('vehicles').select('id, plate_number').is('deleted_at', null),
    admin
      .from('driver_compensation')
      .select('driver_id, vehicle_id, compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
      .is('effective_to', null),
    admin
      .from('expenses')
      .select('driver_id')
      .eq('review_status', 'pending')
      .not('driver_id', 'is', null),
  ]);

  if (driversRes.error) {
    return NextResponse.json({ message: driversRes.error.message }, { status: 500 });
  }

  const plateByVehicle = new Map<string, string>();
  for (const v of (vehiclesRes.data ?? []) as Array<{ id: string; plate_number: string }>) {
    plateByVehicle.set(v.id, v.plate_number);
  }

  const compByDriver = new Map<string, string>();
  for (const c of (compsRes.data ?? []) as Array<{
    driver_id: string;
    compensation_type: string;
    commission_percentage: number | null;
    fixed_salary_amount: number | null;
    bonus_rate: number | null;
  }>) {
    if (compByDriver.has(c.driver_id)) continue;
    if (c.compensation_type === 'commission') {
      compByDriver.set(c.driver_id, `${c.commission_percentage ?? 0}% commission`);
    } else {
      const bonus = c.bonus_rate ? ` + ${c.bonus_rate}%` : '';
      compByDriver.set(
        c.driver_id,
        `SAR ${Number(c.fixed_salary_amount ?? 0).toLocaleString('en-US')}/mo${bonus}`
      );
    }
  }

  const pendingExpCount = new Map<string, number>();
  for (const e of (pendingExpRes.data ?? []) as Array<{ driver_id: string | null }>) {
    if (!e.driver_id) continue;
    pendingExpCount.set(e.driver_id, (pendingExpCount.get(e.driver_id) ?? 0) + 1);
  }

  const drivers = (driversRes.data ?? []) as Array<{
    id: string;
    driver_code: string;
    name: string;
    phone: string | null;
    iqama_number: string | null;
    status: string;
    vehicle_id: string | null;
    bank_name: string | null;
    iban: string | null;
    account_holder_name: string | null;
  }>;

  // Fetch exact live balances via RPC in bounded batches of 12 to avoid overwhelming connections.
  const rows: PayrollDriverRow[] = [];
  const CHUNK_SIZE = 12;
  for (let i = 0; i < drivers.length; i += CHUNK_SIZE) {
    const slice = drivers.slice(i, i + CHUNK_SIZE);
    const balances = await Promise.all(
      slice.map((d) =>
        supabase
          .rpc('get_driver_live_balance', { p_driver_id: d.id })
          .then((r) => (r.error ? null : (r.data as Record<string, unknown> | null)))
      )
    );

    slice.forEach((d, idx) => {
      const b = balances[idx];
      rows.push({
        driverId: d.id,
        driverCode: d.driver_code,
        name: d.name,
        phone: d.phone,
        iqamaNumber: d.iqama_number,
        status: d.status,
        bankName: d.bank_name,
        iban: d.iban,
        accountHolderName: d.account_holder_name,
        vehiclePlate: d.vehicle_id ? (plateByVehicle.get(d.vehicle_id) ?? null) : null,
        payTermsLabel: compByDriver.get(d.id) ?? 'Not set',
        earnedPay: Number(b?.total_driver_pay ?? b?.driver_pay ?? 0),
        cashAndVouchers: Number(b?.cash_collected ?? 0) + Number(b?.vouchers_collected ?? 0),
        expensesPaid: Number(b?.expenses_paid ?? 0),
        handoversConfirmed: Number(b?.handovers_confirmed ?? 0),
        payoutsPaid: Number(b?.payouts_paid ?? 0),
        runningBalance: Number(b?.running_balance ?? 0),
        pendingHandoversCount: Number(b?.handovers_submitted_count ?? 0),
        pendingExpensesCount: pendingExpCount.get(d.id) ?? 0,
      });
    });
  }

  return NextResponse.json({ rows });
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as
    | PayoutInputItem
    | { items?: PayoutInputItem[] };

  const items: PayoutInputItem[] =
    'items' in body && Array.isArray(body.items)
      ? body.items
      : 'driverId' in body
        ? [body as PayoutInputItem]
        : [];

  if (items.length === 0) {
    return NextResponse.json({ message: 'No payouts provided' }, { status: 400 });
  }

  const today = riyadhToday();
  const supabase = await createServerSupabase();
  const ids: string[] = [];
  const notifyTasks: Promise<unknown>[] = [];

  for (const item of items) {
    const amount = Number(item.amount);
    if (!item.driverId || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ message: 'Each payout must have a valid driverId and positive amount' }, { status: 400 });
    }
    const payoutDate = item.payoutDate || today;
    const payoutType = item.payoutType || 'salary';
    const method = item.method || 'bank_transfer';
    const periodMonth = item.periodMonth
      ? `${item.periodMonth.slice(0, 7)}-01`
      : null;

    const { data, error } = await supabase.rpc('admin_record_driver_payout', {
      p_driver_id: item.driverId,
      p_amount: amount,
      p_payout_date: payoutDate,
      p_payout_type: payoutType,
      p_method: method,
      p_reference: item.reference || null,
      p_notes: item.notes || null,
      p_period_month: periodMonth,
      p_receipt_image_url: null,
    });

    if (error) {
      return NextResponse.json({ message: error.message, partialIds: ids }, { status: 400 });
    }
    ids.push(String(data));

    const methodWord = method === 'cash' ? 'Cash' : 'Bank Transfer';
    notifyTasks.push(
      sendPushToDriver({
        driverId: item.driverId,
        title: 'Payout Sent to You',
        body: `Office recorded a payout of ${formatSar(amount)} (${methodWord}). Tap to view in My Cash.`,
        url: '/driver/cash',
      }).catch(() => null)
    );
  }

  await Promise.allSettled(notifyTasks);
  return NextResponse.json({ success: true, ids });
}
