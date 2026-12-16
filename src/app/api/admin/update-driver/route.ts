import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const {
    driverId,
    vehicleId,
    status,
    name,
    phone,
    iqamaNumber,
    iqamaExpiry,
    agreementNotes,
    bumpAgreement,
  } = await request.json();

  if (!driverId) return NextResponse.json({ message: 'driverId required' }, { status: 400 });

  // Vehicle changes go through assign/unassign so pay terms follow the driver.
  if (vehicleId !== undefined) {
    const { error } = vehicleId
      ? await supabase.rpc('assign_driver', { p_vehicle_id: vehicleId, p_driver_id: driverId })
      : await supabase.rpc('unassign_driver', { p_driver_id: driverId });
    if (error) return rpcErrorResponse(error);
  }

  const updates: {
    status?: string;
    name?: string;
    phone?: string | null;
    iqama_number?: string | null;
    iqama_expiry?: string | null;
    agreement_notes?: string | null;
    agreement_version?: number;
    agreement_accepted_at?: null;
    agreement_accepted_version?: null;
    updated_at?: string;
  } = {};

  if (status !== undefined) updates.status = status;

  if (name !== undefined) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) {
      return NextResponse.json({ message: 'Driver name cannot be empty.' }, { status: 400 });
    }
    updates.name = trimmed;
  }

  if (phone !== undefined) {
    const trimmedPhone = typeof phone === 'string' ? phone.trim() : '';
    updates.phone = trimmedPhone || null;
  }

  if (iqamaNumber !== undefined) {
    const trimmedIqama = typeof iqamaNumber === 'string' ? iqamaNumber.trim() : '';
    if (trimmedIqama && !/^\d{10}$/.test(trimmedIqama)) {
      return NextResponse.json(
        { message: 'Iqama ID must be a valid 10-digit number.' },
        { status: 400 }
      );
    }
    updates.iqama_number = trimmedIqama || null;
  }

  if (iqamaExpiry !== undefined) {
    updates.iqama_expiry =
      typeof iqamaExpiry === 'string' && iqamaExpiry.trim() ? iqamaExpiry.trim() : null;
  }

  if (agreementNotes !== undefined) {
    updates.agreement_notes =
      typeof agreementNotes === 'string' && agreementNotes.trim() ? agreementNotes.trim() : null;
  }

  if (bumpAgreement) {
    const { data: current } = await supabase
      .from('drivers')
      .select('agreement_version')
      .eq('id', driverId)
      .single();
    updates.agreement_version = Number(current?.agreement_version ?? 1) + 1;
    updates.agreement_accepted_at = null;
    updates.agreement_accepted_version = null;
  }

  if (Object.keys(updates).length > 0) {
    updates.updated_at = new Date().toISOString();
    const { error } = await supabase.from('drivers').update(updates).eq('id', driverId);
    if (error) {
      const msg = error.message.includes('idx_drivers_iqama_unique')
        ? 'That Iqama ID is already assigned to another driver.'
        : error.message;
      return NextResponse.json({ message: msg }, { status: 400 });
    }
  }

  return NextResponse.json({ success: true });
}
