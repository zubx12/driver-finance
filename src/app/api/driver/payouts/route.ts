import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function GET() {
  const supabase = await createServerSupabase();
  const { data: driverId, error: idErr } = await supabase.rpc('my_driver_id');
  if (idErr || !driverId) {
    return NextResponse.json({ message: 'Driver session required' }, { status: 401 });
  }

  const [payoutsRes, balRes] = await Promise.all([
    supabase
      .from('driver_payouts')
      .select(
        'id, payout_date, amount, payout_type, method, reference, notes, driver_ack_status, driver_ack_at, driver_ack_note'
      )
      .order('payout_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_driver_live_balance', { p_driver_id: driverId }),
  ]);

  if (payoutsRes.error) {
    return NextResponse.json({ message: payoutsRes.error.message }, { status: 500 });
  }

  const payouts = (payoutsRes.data ?? []).map((p) => ({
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

  return NextResponse.json({
    payouts,
    liveBalance: balRes.error ? null : balRes.data,
  });
}

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  const { data: driverId, error: idErr } = await supabase.rpc('my_driver_id');
  if (idErr || !driverId) {
    return NextResponse.json({ message: 'Driver session required' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    payoutId?: string;
    status?: string;
    note?: string;
  };
  const payoutId = body.payoutId?.trim() ?? '';
  const status = body.status === 'disputed' ? 'disputed' : body.status === 'acknowledged' ? 'acknowledged' : '';

  if (!payoutId || !status) {
    return NextResponse.json(
      { message: 'Valid payoutId and status (acknowledged/disputed) are required' },
      { status: 400 }
    );
  }

  const { error } = await supabase.rpc('driver_ack_payout', {
    p_payout_id: payoutId,
    p_status: status,
    p_note: body.note?.trim() || null,
  });

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
