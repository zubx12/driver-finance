import { createClient } from '@/lib/supabase/client';

export interface DbSalaryCalculation {
  id: string;
  period_start: string;
  period_end: string;
  vehicle_id: string;
  total_revenue: number;
  total_expenses: number;
  net_revenue: number;
  driver_pay_total: number;
  status: 'draft' | 'finalized';
  created_at: string;
  finalized_at: string | null;
}

export interface DbDriverPayCalculation {
  id: string;
  calculation_id: string;
  driver_id: string;
  driver_compensation_id: string | null;
  compensation_type: 'commission' | 'fixed_salary';
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
  bonus_rate: number;
  driver_pay_amount: number;
  created_at: string;
}

export interface SalaryCalculationWithPay extends DbSalaryCalculation {
  driverPay: DbDriverPayCalculation[];
}

/** Get all salary calculations for a vehicle, newest first. */
export async function getCalculationsForVehicle(
  vehicleId: string
): Promise<SalaryCalculationWithPay[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('salary_calculations')
    .select('*, driver_pay_calculations(*)')
    .eq('vehicle_id', vehicleId)
    .order('period_start', { ascending: false });

  if (error) throw new Error(`getCalculationsForVehicle: ${error.message}`);
  return (data ?? []).map(row => ({
    ...row,
    driverPay: row.driver_pay_calculations ?? [],
  }));
}

/** Get all driver pay calculations for the currently logged-in driver. */
export async function getMyDriverPayCalculations(): Promise<DbDriverPayCalculation[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('driver_pay_calculations')
    .select('*, salary_calculations(period_start, period_end, vehicle_id, status)')
    .order('created_at', { ascending: false });

  if (error) throw new Error(`getMyDriverPayCalculations: ${error.message}`);
  return data ?? [];
}
