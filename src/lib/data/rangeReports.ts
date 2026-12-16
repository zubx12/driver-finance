import { createClient } from '@/lib/supabase/client';
import type {
  DriverLiveBalance,
  DriverRangeRecords,
  VehicleRangeRecords,
} from './dailyLedger';

export * from './dailyLedger';

export async function fetchDriverLiveBalance(
  driverId: string
): Promise<DriverLiveBalance> {
  const { data, error } = await createClient().rpc('get_driver_live_balance', {
    p_driver_id: driverId,
  });
  if (error) throw new Error(error.message);
  return data as DriverLiveBalance;
}

export async function fetchDriverRangeRecords(
  driverId: string,
  start: string,
  end: string
): Promise<DriverRangeRecords> {
  const { data, error } = await createClient().rpc('get_driver_range_records', {
    p_driver_id: driverId,
    p_start: start,
    p_end: end,
  });
  if (error) throw new Error(error.message);
  return data as DriverRangeRecords;
}

export async function fetchVehicleRangeRecords(
  vehicleId: string,
  start: string,
  end: string
): Promise<VehicleRangeRecords> {
  const { data, error } = await createClient().rpc('get_vehicle_range_records', {
    p_vehicle_id: vehicleId,
    p_start: start,
    p_end: end,
  });
  if (error) throw new Error(error.message);
  return data as VehicleRangeRecords;
}
