import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: driverId, error: idErr } = await supabase.rpc('my_driver_id');
  if (idErr || !driverId) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
  const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth.trim() : '';
  const userAgent =
    typeof request.headers.get('user-agent') === 'string'
      ? request.headers.get('user-agent')!.slice(0, 250)
      : null;

  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json(
      { message: 'Valid push subscription endpoint and keys are required.' },
      { status: 400 }
    );
  }

  const { error } = await supabase.from('driver_push_subscriptions').upsert(
    {
      driver_id: driverId,
      endpoint,
      p256dh,
      auth,
      user_agent: userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}

export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const { data: driverId } = await supabase.rpc('my_driver_id');
  if (!driverId) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!endpoint) {
    return NextResponse.json({ message: 'endpoint required' }, { status: 400 });
  }

  const { error } = await supabase
    .from('driver_push_subscriptions')
    .delete()
    .eq('driver_id', driverId)
    .eq('endpoint', endpoint);

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
