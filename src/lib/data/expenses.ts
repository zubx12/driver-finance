import { riyadhToday } from '@/lib/dates';
import { createClient } from '@/lib/supabase/client';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DbExpense {
  id: string;
  driver_id: string;
  vehicle_id: string | null;
  allocation: 'Vehicle' | 'Driver' | 'Company';
  amount: number;
  category: string;
  payment_method: 'Cash' | 'Card' | 'Transfer';
  paid_by: ExpensePaidBy;
  description?: string;
  receipt_image_url: string; // NOT NULL in DB — always required
  expense_date: string; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
}

/** Only 'Vehicle' expenses reduce a vehicle's net (docs/payout-rules.md, D5). */
export type ExpenseAllocation = 'Vehicle' | 'Driver' | 'Company';

/**
 * Whose money paid the expense (Phase 7C). Only 'driver' counts in the
 * driver's monthly settlement: paid from cash in hand or the driver's own pocket.
 */
export type ExpensePaidBy = 'driver' | 'company' | 'office';

export interface InsertExpensePayload {
  driver_id: string;
  vehicle_id: string | null; // null unless allocation is 'Vehicle'
  allocation: ExpenseAllocation;
  amount: number;
  category: string;
  payment_method: 'Cash' | 'Card' | 'Transfer';
  paid_by?: ExpensePaidBy; // derived from payment_method by the server if omitted
  description?: string;
  receipt_image_url: string; // Must be uploaded to Storage first
  expense_date: string;
}

// ─── Receipt upload ───────────────────────────────────────────────────────────

/**
 * Upload a receipt image to Supabase Storage.
 * Returns the full path (used to generate signed URLs later).
 * Path format: {driverId}/{date}/{uuid}.jpg
 */
export async function uploadReceipt(
  driverId: string,
  date: string,
  file: File
): Promise<string> {
  const supabase = createClient();
  const ext = file.name.split('.').pop() ?? 'jpg';
  const path = `${driverId}/${date}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from('receipts')
    .upload(path, file, { upsert: false });

  if (error) throw new Error(`uploadReceipt: ${error.message}`);
  return path;
}

/**
 * Upload a receipt from a base64 string (used by offline sync worker).
 * Converts base64 → Blob → uploads to Storage.
 */
export async function uploadReceiptFromBase64(
  driverId: string,
  date: string,
  base64: string,
  mimeType: string = 'image/jpeg'
): Promise<string> {
  const byteString = atob(base64.split(',')[1] ?? base64);
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
  const blob = new Blob([ab], { type: mimeType });
  const file = new File([blob], 'receipt.jpg', { type: mimeType });
  return uploadReceipt(driverId, date, file);
}

export function normalizeReceiptPath(rawPath: string): string {
  return rawPath.trim().replace(/^\/+/, '').replace(/^receipts\//, '');
}

/**
 * Get a short-lived signed URL for displaying a receipt image.
 * Never expose the storage path directly in the UI — always use signed URLs.
 */
export async function getReceiptSignedUrl(path: string, expiresInSeconds = 3600): Promise<string> {
  const clean = normalizeReceiptPath(path);
  if (/^https?:\/\//i.test(clean)) return clean;

  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from('receipts')
    .createSignedUrl(clean, expiresInSeconds);

  if (error) throw new Error(`getReceiptSignedUrl: ${error.message}`);
  return data.signedUrl;
}

// ─── Driver expense queries ───────────────────────────────────────────────────

/** Get all expenses for a driver within a date range. RLS scopes to own rows. */
export async function getDriverExpenses(
  driverId: string,
  start: string,
  end: string
): Promise<DbExpense[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .eq('driver_id', driverId)
    .gte('expense_date', start)
    .lte('expense_date', end)
    .order('expense_date', { ascending: false });

  if (error) throw new Error(`getDriverExpenses: ${error.message}`);
  return data ?? [];
}

/** Get today's expenses for the "My Day" view. */
export async function getDriverTodayExpenses(driverId: string): Promise<DbExpense[]> {
  const today = riyadhToday();
  return getDriverExpenses(driverId, today, today);
}

/**
 * Insert a new expense.
 * Receipt must already be uploaded to Storage before calling this.
 * The DB NOT NULL constraint on receipt_image_url enforces this.
 */
export async function insertExpense(payload: InsertExpensePayload): Promise<DbExpense> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('expenses')
    .insert(payload)
    .select()
    .single();

  if (error) throw new Error(`insertExpense: ${error.message}`);
  return data;
}

/** Update an expense. RLS blocks updates to any expense that isn't today's. */
export async function updateExpense(
  id: string,
  updates: Partial<Pick<DbExpense, 'amount' | 'category' | 'description' | 'payment_method'>>
): Promise<DbExpense> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('expenses')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw new Error(`updateExpense: ${error.message}`);
  return data;
}

// ─── Admin expense queries ───────────────────────────────────────────────────

/** Get all expenses for a vehicle within a period. Used by the admin dashboard. */
export async function getVehicleExpenses(
  vehicleId: string,
  start: string,
  end: string
): Promise<DbExpense[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .eq('vehicle_id', vehicleId)
    .gte('expense_date', start)
    .lte('expense_date', end)
    .order('expense_date', { ascending: false });

  if (error) throw new Error(`getVehicleExpenses: ${error.message}`);
  return data ?? [];
}

export interface AdminAddExpensePayload {
  driverId: string;
  vehicleId: string | null;
  expenseDate: string;
  amount: number;
  category: string;
  paymentMethod: 'Cash' | 'Card' | 'Transfer';
  paidBy: ExpensePaidBy;
  allocation: ExpenseAllocation;
  description?: string;
  receiptFile?: File | null;
}

/**
 * Admin-only helper: optionally uploads receipt/invoice to Storage under {driverId}/{date}/{uuid}.ext
 * and calls admin_add_expense RPC so triggers handle month locks, audit_log, and daily_summary.
 */
export async function adminAddExpense(payload: AdminAddExpensePayload): Promise<DbExpense> {
  const receiptPath = payload.receiptFile
    ? await uploadReceipt(payload.driverId, payload.expenseDate, payload.receiptFile)
    : null;
  const { data, error } = await createClient().rpc('admin_add_expense', {
    p_driver_id: payload.driverId,
    p_vehicle_id: payload.allocation === 'Vehicle' ? payload.vehicleId : null,
    p_expense_date: payload.expenseDate,
    p_amount: payload.amount,
    p_category: payload.category,
    p_payment_method: payload.paymentMethod,
    p_paid_by: payload.paidBy,
    p_allocation: payload.allocation,
    p_description: payload.description?.trim() || null,
    p_receipt_image_url: receiptPath,
  });
  if (error) throw new Error(error.message);
  return data as DbExpense;
}
