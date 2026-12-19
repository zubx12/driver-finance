import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { createClient as createServerSupabase } from '@/lib/supabase/server';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    payerId?: string | null;
    payerName?: string | null;
    from?: string | null;
    to?: string | null;
  };

  const payerId =
    typeof body.payerId === 'string' && UUID_RE.test(body.payerId.trim())
      ? body.payerId.trim()
      : null;
  const payerName = typeof body.payerName === 'string' ? body.payerName.trim() : null;
  const from = typeof body.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.from) ? body.from : null;
  const to = typeof body.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.to) ? body.to : null;

  if (!payerId && !payerName) {
    return NextResponse.json({ message: 'Company / payer is required' }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('collect_company_vouchers', {
    p_payer_id: payerId,
    p_payer_name: payerName,
    p_from: from,
    p_to: to,
  });

  if (error) return rpcErrorResponse(error);
  return NextResponse.json({ collected: Number(data ?? 0) });
}
