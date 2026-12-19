import { NextResponse } from 'next/server';
import { createClient as createServerSupabase } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';
import { riyadhToday } from '@/lib/dates';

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

  const driverSelect =
    'id, name, username, phone, iqama_number, agreement_notes, agreement_version, agreement_accepted_at, agreement_accepted_version, status, vehicle_id';

  const { data: driver, error: driverErr } = await supabase
    .from('drivers')
    .select(driverSelect)
    .eq('linked_auth_id', userId)
    .maybeSingle();

  if (driverErr) {
    return NextResponse.json({ message: driverErr.message }, { status: 500 });
  }

  if (!driver) {
    return NextResponse.json({
      driver: null,
      vehicle: null,
      compensation: null,
      reminders: [],
      email: typeof claims.email === 'string' ? claims.email : null,
    });
  }

  const today = riyadhToday();
  const [vehicleRes, compRes, remindersRes] = await Promise.all([
    driver.vehicle_id
      ? supabase
          .from('vehicles')
          .select('make, model, plate_number')
          .eq('id', driver.vehicle_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    driver.vehicle_id
      ? supabase
          .from('driver_compensation')
          .select('compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
          .eq('driver_id', driver.id)
          .eq('vehicle_id', driver.vehicle_id)
          .lte('effective_from', today)
          .or(`effective_to.is.null,effective_to.gt.${today}`)
          .order('effective_from', { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.rpc('get_driver_reminders'),
  ]);

  return NextResponse.json({
    driver,
    vehicle: vehicleRes.data ?? null,
    compensation: compRes.data ?? null,
    reminders: !remindersRes.error && Array.isArray(remindersRes.data) ? remindersRes.data : [],
    email: typeof claims.email === 'string' ? claims.email : null,
  });
}
