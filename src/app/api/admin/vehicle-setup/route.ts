import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const vehicleId = request.nextUrl.searchParams.get('vehicleId')?.trim() ?? '';
  if (!vehicleId) {
    return NextResponse.json({ message: 'vehicleId is required' }, { status: 400 });
  }

  const admin = getServiceAdmin();
  const [vehRes, drvRes, compRes] = await Promise.all([
    admin.from('vehicles').select('make, model, plate_number').eq('id', vehicleId).single(),
    admin.from('drivers').select('id, name, username').is('deleted_at', null).eq('vehicle_id', vehicleId).maybeSingle(),
    admin
      .from('driver_compensation')
      .select('compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
      .eq('vehicle_id', vehicleId)
      .is('effective_to', null)
      .maybeSingle(),
  ]);

  if (vehRes.error) {
    return NextResponse.json({ message: vehRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    vehicle: vehRes.data,
    assignedDriver: drvRes.data ?? null,
    compensation: compRes.data ?? null,
  });
}
