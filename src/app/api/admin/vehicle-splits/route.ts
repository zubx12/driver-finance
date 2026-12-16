import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';
import { rpcErrorResponse } from '@/lib/supabase/rpc-error';

/**
 * Save a vehicle's driver pay terms in one transaction.
 * Unchanged terms are left untouched.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const { vehicleId, driverPayType, driverCommission, driverSalary, driverBonus } = await request.json();
  if (!vehicleId || !driverPayType) {
    return NextResponse.json({ message: 'vehicleId and driverPayType are required' }, { status: 400 });
  }

  const pDriverPay = {
    compensation_type: driverPayType,
    commission_percentage: driverPayType === 'commission' ? driverCommission : null,
    fixed_salary_amount: driverPayType === 'fixed_salary' ? driverSalary : null,
    bonus_rate: driverBonus ?? 0,
  };

  const { error } = await supabase.rpc('set_vehicle_driver_pay', {
    p_vehicle_id: vehicleId,
    p_driver_pay: pDriverPay,
  });
  if (error) return rpcErrorResponse(error);

  return NextResponse.json({ success: true });
}
