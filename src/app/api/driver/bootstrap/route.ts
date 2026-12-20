import { NextResponse } from 'next/server';
import { createClient as createServerSupabase } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';
import type { DriverBootPayload } from '@/lib/driver/boot';

export async function GET() {
  const supabase = await createServerSupabase();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  const userId = typeof claims?.sub === 'string' ? claims.sub : null;

  if (!claims || !userId) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const role = getAppRole({
    app_metadata: (claims.app_metadata ?? {}) as Record<string, unknown>,
  });
  if (role !== 'driver') {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const { data, error } = await supabase.rpc('get_driver_boot_profile');
  if (error) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }

  const payload = (data ?? { driver: null, vehicle: null, compensation: null }) as Omit<
    DriverBootPayload,
    'email'
  >;

  return NextResponse.json({
    driver: payload.driver ?? null,
    vehicle: payload.vehicle ?? null,
    compensation: payload.compensation ?? null,
    email: typeof claims.email === 'string' ? claims.email : null,
  });
}
