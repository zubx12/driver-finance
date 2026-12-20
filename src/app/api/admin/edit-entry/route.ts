import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { formatSar } from '@/lib/format';
import { sendPushToDriver } from '@/lib/push/sendDriverPush';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    kind?: 'ride' | 'expense';
    id?: string;
    amount?: number;
    date?: string;
    reason?: string;
    // Ride fields
    paymentMethod?: string;
    payerName?: string | null;
    reference?: string | null;
    route?: string | null;
    notes?: string | null;
    // Expense fields
    category?: string;
    description?: string | null;
    paidBy?: string;
  };

  const kind = body.kind;
  const id = body.id?.trim() ?? '';
  const amount = Number(body.amount);
  const date = body.date?.trim() ?? '';
  const reason = body.reason?.trim() ?? '';

  if ((kind !== 'ride' && kind !== 'expense') || !id || !Number.isFinite(amount) || amount <= 0 || !date || !reason) {
    return NextResponse.json(
      { message: 'Valid kind, id, positive amount, date, and reason are required' },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabase();

  const { data, error } =
    kind === 'ride'
      ? await supabase.rpc('admin_edit_ride', {
          p_ride_id: id,
          p_amount: amount,
          p_ride_date: date,
          p_payment_method: body.paymentMethod === 'Voucher' ? 'Voucher' : 'Cash',
          p_payer_name: body.payerName?.trim() || null,
          p_reference: body.reference?.trim() || null,
          p_route: body.route?.trim() || null,
          p_notes: body.notes?.trim() || null,
          p_reason: reason,
        })
      : await supabase.rpc('admin_edit_expense', {
          p_expense_id: id,
          p_amount: amount,
          p_expense_date: date,
          p_category: body.category?.trim() || 'Other',
          p_description: body.description?.trim() || null,
          p_paid_by: body.paidBy || 'driver',
          p_payment_method: body.paymentMethod || 'Cash',
          p_reason: reason,
        });

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 400 });
  }

  const resObj = (data ?? {}) as {
    mode?: string;
    delta?: number;
    driver_id?: string | null;
    old_amount?: number;
    new_amount?: number;
    date?: string;
  };

  if (resObj.driver_id && Number(resObj.delta ?? 0) !== 0) {
    const label = kind === 'ride' ? 'ride' : 'expense';
    await sendPushToDriver({
      driverId: resObj.driver_id,
      title: `Office Adjusted ${kind === 'ride' ? 'Ride' : 'Expense'}`,
      body: `Your ${label} (${resObj.date ?? date}) was corrected from ${formatSar(resObj.old_amount ?? 0)} to ${formatSar(resObj.new_amount ?? amount)}. Reason: ${reason}`,
      url: '/driver/history',
    }).catch(() => null);
  }

  return NextResponse.json({ success: true, ...resObj });
}
