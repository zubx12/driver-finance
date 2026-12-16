import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getAppRole } from '@/lib/auth/roles';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

const DOMAIN = 'driverfinance.internal';

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const body = await request.json();
  const {
    name,
    username,
    password,
    status = 'Active',
    vehicleId,
    iqamaNumber,
    iqamaExpiry,
    phone,
    agreementNotes,
    paySetup,
  } = body;

  const trimmedName = typeof name === 'string' ? name.trim() : '';
  const trimmedUsername = typeof username === 'string' ? username.trim() : '';
  if (!trimmedName || !trimmedUsername || !password) {
    return NextResponse.json(
      { message: 'Name, username, and password are required.' },
      { status: 400 }
    );
  }

  if (typeof password !== 'string' || password.length < 8) {
    return NextResponse.json(
      { message: 'Password must be at least 8 characters.' },
      { status: 400 }
    );
  }
  if (!/\d/.test(password)) {
    return NextResponse.json(
      { message: 'Password must contain at least one number.' },
      { status: 400 }
    );
  }

  const trimmedIqama = typeof iqamaNumber === 'string' ? iqamaNumber.trim() : '';
  if (trimmedIqama && !/^\d{10}$/.test(trimmedIqama)) {
    return NextResponse.json(
      { message: 'Iqama ID must be a valid 10-digit number.' },
      { status: 400 }
    );
  }

  const trimmedPhone = typeof phone === 'string' ? phone.trim() : '';
  const trimmedExpiry = typeof iqamaExpiry === 'string' && iqamaExpiry.trim() ? iqamaExpiry.trim() : null;
  const trimmedNotes = typeof agreementNotes === 'string' && agreementNotes.trim() ? agreementNotes.trim() : null;

  const cleanUsername = trimmedUsername.toLowerCase().replace(/\s+/g, '_');
  const localPart = cleanUsername.includes('@') ? cleanUsername.split('@')[0] : cleanUsername;
  const email = `${localPart}@${DOMAIN}`;

  const adminClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Check Iqama uniqueness before creating auth user
  if (trimmedIqama) {
    const { data: existingIqama } = await adminClient
      .from('drivers')
      .select('id, name')
      .eq('iqama_number', trimmedIqama)
      .maybeSingle();
    if (existingIqama) {
      return NextResponse.json(
        { message: `Iqama ID ${trimmedIqama} is already registered to ${existingIqama.name}.` },
        { status: 400 }
      );
    }
  }

  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: 'driver', roles: ['driver'] },
    user_metadata: { name: trimmedName, username: localPart },
  });

  if (authError) {
    return NextResponse.json({ message: authError.message }, { status: 400 });
  }

  const { data: driverData, error: dbError } = await adminClient
    .from('drivers')
    .insert({
      name: trimmedName,
      username: localPart,
      linked_auth_id: authData.user.id,
      status,
      phone: trimmedPhone || null,
      iqama_number: trimmedIqama || null,
      iqama_expiry: trimmedExpiry,
      agreement_notes: trimmedNotes,
      vehicle_id: null,
    })
    .select('id, driver_code')
    .single();

  if (dbError) {
    await adminClient.auth.admin.deleteUser(authData.user.id);
    return NextResponse.json({ message: dbError.message }, { status: 500 });
  }

  const rollbackNewDriver = async () => {
    await adminClient.from('drivers').delete().eq('id', driverData.id);
    await adminClient.auth.admin.deleteUser(authData.user.id);
  };

  // Assign vehicle via RPC so existing driver on that vehicle is cleanly unassigned
  // and driver_vehicle_assignments history is properly recorded.
  if (vehicleId) {
    const { error: assignErr } = await supabaseAuth.rpc('assign_driver', {
      p_vehicle_id: vehicleId,
      p_driver_id: driverData.id,
    });
    if (assignErr) {
      await rollbackNewDriver();
      return rpcErrorResponse(assignErr);
    }

    if (paySetup && status === 'Active') {
      const driverPayPayload = {
        compensation_type: paySetup.driverPayType,
        commission_percentage:
          paySetup.driverPayType === 'commission' ? Number(paySetup.driverCommission) : null,
        fixed_salary_amount:
          paySetup.driverPayType === 'fixed_salary' ? Number(paySetup.driverSalary) : null,
        bonus_rate:
          paySetup.driverPayType === 'fixed_salary' ? Number(paySetup.driverBonus || 0) : 0,
      };
      const { error: payErr } = await supabaseAuth.rpc('set_vehicle_driver_pay', {
        p_vehicle_id: vehicleId,
        p_driver_pay: driverPayPayload,
      });
      if (payErr) {
        await supabaseAuth.rpc('unassign_driver', { p_driver_id: driverData.id });
        await rollbackNewDriver();
        return rpcErrorResponse(payErr);
      }
    }
  }

  return NextResponse.json(
    {
      driverId: driverData.id,
      driverCode: driverData.driver_code,
      username: localPart,
    },
    { status: 201 }
  );
}
