import { createClient } from '@/lib/supabase/client';
import { riyadhToday } from '@/lib/dates';

// Driver monthly settlement (money-flow plan §2, Phase 7D). Calculated in the
// database: get_driver_settlement / get_driver_settlements / close / reopen.

export interface SettlementPayLine {
  vehicle_id: string;
  vehicle: string;
  calculation_id: string;
  status: 'draft' | 'finalized' | string;
  driver_pay: number;
}

export interface DriverSettlement {
  driver_id: string;
  driver_name: string | null;
  /** Active / Leaving / Left ...: a write-off is offered only while Leaving. */
  driver_status?: string | null;
  period_start: string;
  period_end: string;
  status: 'open' | 'closed';
  /** + the driver owes the office, − the office owes the driver */
  opening_balance: number;
  cash_collected: number;
  vouchers_collected: number;
  expenses_paid: number;
  driver_pay: number;
  handovers_confirmed: number;
  payouts_paid?: number;
  closing_balance: number;
  handovers_submitted: number;
  handovers_submitted_count: number;
  handovers_disputed: number;
  pay_lines: SettlementPayLine[];
  /** Reasons the month cannot be closed yet (empty when ready or closed). */
  blockers: string[];
  // Present once closed.
  settled_amount?: number;
  /** Final settlement of a leaving driver: the part not to be paid (with reason). */
  written_off?: number;
  write_off_reason?: string | null;
  carried_forward?: number;
  settle_method?: 'cash' | 'bank_transfer' | null;
  settle_reference?: string | null;
  note?: string | null;
  closed_at?: string;
}

/** 'YYYY-MM' of the month before the current Riyadh month (the usual month to settle). */
export function previousMonth(): string {
  const [y, m] = riyadhToday().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function currentMonth(): string {
  return riyadhToday().slice(0, 7);
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export async function fetchSettlements(month: string): Promise<DriverSettlement[]> {
  const { data, error } = await createClient().rpc('get_driver_settlements', { p_month: `${month}-01` });
  if (error) throw new Error(error.message);
  return (data ?? []) as DriverSettlement[];
}

export async function fetchSettlement(driverId: string, month: string): Promise<DriverSettlement> {
  const { data, error } = await createClient().rpc('get_driver_settlement', { p_driver_id: driverId, p_month: `${month}-01` });
  if (error) throw new Error(error.message);
  return data as DriverSettlement;
}

export async function closeSettlement(args: {
  driverId: string;
  month: string;
  settledAmount: number;
  method: 'cash' | 'bank_transfer' | null;
  reference?: string;
  note?: string;
  writeOff?: number;
  writeOffReason?: string;
}): Promise<void> {
  const { error } = await createClient().rpc('close_driver_settlement', {
    p_driver_id: args.driverId,
    p_month: `${args.month}-01`,
    p_settled_amount: args.settledAmount,
    p_method: args.method,
    p_reference: args.reference || null,
    p_note: args.note || null,
    p_write_off: args.writeOff ?? 0,
    p_write_off_reason: args.writeOffReason || null,
  });
  if (error) throw new Error(error.message);
}

export async function reopenSettlement(driverId: string, month: string, reason: string): Promise<void> {
  const { error } = await createClient().rpc('reopen_driver_settlement', {
    p_driver_id: driverId, p_month: `${month}-01`, p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

export async function recordAdminHandover(args: {
  driverId: string;
  amount: number;
  handoverDate: string;
  method: 'cash' | 'bank_transfer';
  reference?: string;
  notes?: string;
}): Promise<string> {
  const { data, error } = await createClient().rpc('admin_record_handover', {
    p_driver_id: args.driverId,
    p_amount: args.amount,
    p_handover_date: args.handoverDate,
    p_method: args.method,
    p_reference: args.reference || null,
    p_notes: args.notes || null,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export type PayoutType = 'salary' | 'commission' | 'advance' | 'reimbursement' | 'final_clearance';

export interface DriverPayout {
  id: string;
  date: string;
  amount: number;
  payout_type: PayoutType | string;
  method: 'cash' | 'bank_transfer' | string;
  reference: string | null;
  notes: string | null;
  driver_ack_status: 'recorded' | 'acknowledged' | 'disputed' | string;
  driver_ack_at?: string | null;
  driver_ack_note?: string | null;
  voided_at?: string | null;
}

export async function recordDriverPayout(args: {
  driverId: string;
  amount: number;
  payoutDate: string;
  payoutType: PayoutType;
  method: 'cash' | 'bank_transfer';
  reference?: string;
  notes?: string;
  periodMonth?: string;
}): Promise<{ ids: string[] }> {
  const res = await fetch('/api/admin/payouts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = (await res.json().catch(() => ({}))) as { ids?: string[]; message?: string };
  if (!res.ok) throw new Error(body.message ?? 'Could not record payout');
  return { ids: body.ids ?? [] };
}

export async function voidDriverPayout(payoutId: string, reason: string): Promise<void> {
  const res = await fetch('/api/admin/void-payout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payoutId, reason }),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new Error(body.message ?? 'Could not void payout');
}

export async function ackDriverPayout(args: {
  payoutId: string;
  status: 'acknowledged' | 'disputed';
  note?: string;
}): Promise<void> {
  const res = await fetch('/api/driver/payouts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new Error(body.message ?? 'Could not update confirmation');
}

export async function quickSettleDriverMonth(args: {
  driverId: string;
  month: string;
  settledAmount: number;
  method: 'cash' | 'bank_transfer' | null;
  reference?: string;
  note?: string;
  writeOff?: number;
  writeOffReason?: string;
}): Promise<DriverSettlement> {
  const { data, error } = await createClient().rpc('admin_quick_settle_driver_month', {
    p_driver_id: args.driverId,
    p_month: `${args.month}-01`,
    p_settled_amount: args.settledAmount,
    p_method: args.method,
    p_reference: args.reference || null,
    p_note: args.note || null,
    p_write_off: args.writeOff ?? 0,
    p_write_off_reason: args.writeOffReason || null,
  });
  if (error) throw new Error(error.message);
  return data as DriverSettlement;
}
