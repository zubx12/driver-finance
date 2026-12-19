import type {
  DriverLiveBalance,
  DriverRangeRecords,
  VehicleRangeRecords,
} from './dailyLedger';

export * from './dailyLedger';

const CACHE_TTL_MS = 30_000;
const liveBalanceCache = new Map<string, { at: number; data: DriverLiveBalance }>();
const driverRangeCache = new Map<string, { at: number; data: DriverRangeRecords }>();
const vehicleRangeCache = new Map<string, { at: number; data: VehicleRangeRecords }>();

export function invalidateRangeReportsCache(): void {
  liveBalanceCache.clear();
  driverRangeCache.clear();
  vehicleRangeCache.clear();
}

export function seedDriverRangeCache(driverId: string, start: string, end: string, data: DriverRangeRecords): void {
  driverRangeCache.set(`${driverId}:${start}:${end}`, { at: Date.now(), data });
}

export function seedDriverLiveBalanceCache(driverId: string, data: DriverLiveBalance): void {
  liveBalanceCache.set(driverId, { at: Date.now(), data });
}

export async function fetchDriverLiveBalance(
  driverId: string,
  force = false
): Promise<DriverLiveBalance> {
  if (!force) {
    const hit = liveBalanceCache.get(driverId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  }
  const qs = new URLSearchParams({ action: 'live-balance', driverId });
  const res = await fetch(`/api/admin/driver-detail?${qs.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body?.message ?? 'Could not load driver balance.');
  liveBalanceCache.set(driverId, { at: Date.now(), data: body as DriverLiveBalance });
  return body as DriverLiveBalance;
}

export async function fetchDriverRangeRecords(
  driverId: string,
  start: string,
  end: string,
  force = false
): Promise<DriverRangeRecords> {
  const key = `${driverId}:${start}:${end}`;
  if (!force) {
    const hit = driverRangeCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  }
  const qs = new URLSearchParams({ action: 'range', driverId, start, end });
  const res = await fetch(`/api/admin/driver-detail?${qs.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body?.message ?? 'Could not load driver records.');
  driverRangeCache.set(key, { at: Date.now(), data: body as DriverRangeRecords });
  return body as DriverRangeRecords;
}

export async function fetchVehicleRangeRecords(
  vehicleId: string,
  start: string,
  end: string,
  force = false
): Promise<VehicleRangeRecords> {
  const key = `${vehicleId}:${start}:${end}`;
  if (!force) {
    const hit = vehicleRangeCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  }
  const qs = new URLSearchParams({ vehicleId, start, end });
  const res = await fetch(`/api/admin/vehicle-detail?${qs.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body?.message ?? 'Could not load vehicle records.');
  vehicleRangeCache.set(key, { at: Date.now(), data: body as VehicleRangeRecords });
  return body as VehicleRangeRecords;
}
