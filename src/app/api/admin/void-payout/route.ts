import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { createClient as createServerSupabase } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    payoutId?: string;
    reason?: string;
  };
  const payoutId = body.payoutId?.trim() ?? '';
  const reason = body.reason?.trim() ?? '';

  if (!payoutId || !reason) {
    return NextResponse.json(
      { message: 'payoutId and reason are required' },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('admin_void_driver_payout', {
    p_payout_id: payoutId,
    p_reason: reason,
  });

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
