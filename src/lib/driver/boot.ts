export interface DriverReminderItem {
  id: string;
  code: string;
  severity: 'warning' | 'danger';
  days_missing: number | null;
  title: string;
  detail: string;
  href: string;
}

export interface DriverBootDriver {
  id: string;
  name: string;
  username: string | null;
  phone: string | null;
  iqama_number: string | null;
  agreement_notes: string | null;
  agreement_version: number | null;
  agreement_accepted_at: string | null;
  agreement_accepted_version: number | null;
  status: string;
  vehicle_id: string | null;
}

export interface DriverBootVehicle {
  make: string;
  model: string;
  plate_number: string;
}

export interface DriverBootCompensation {
  compensation_type: 'commission' | 'fixed_salary';
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
  bonus_rate: number | null;
}

export interface DriverBootPayload {
  driver: DriverBootDriver | null;
  vehicle: DriverBootVehicle | null;
  compensation: DriverBootCompensation | null;
  email?: string | null;
}

export interface DriverProfile {
  driverId: string;
  driverName: string;
  username: string;
  phone: string | null;
  iqamaNumber: string | null;
  agreementNotes: string | null;
  agreementVersion: number;
  agreementAcceptedAt: string | null;
  agreementAcceptedVersion: number | null;
  status: string;
  vehicleId: string | null;
  vehicleMake: string;
  vehicleModel: string;
  vehiclePlate: string;
  payType: 'commission' | 'fixed_salary' | null;
  commissionRate: number | null;
  fixedSalary: number | null;
  bonusRate: number;
}

export const defaultDriverProfile: DriverProfile = {
  driverId: '',
  driverName: '',
  username: '',
  phone: null,
  iqamaNumber: null,
  agreementNotes: null,
  agreementVersion: 1,
  agreementAcceptedAt: null,
  agreementAcceptedVersion: null,
  status: 'Active',
  vehicleId: null,
  vehicleMake: '',
  vehicleModel: '',
  vehiclePlate: '',
  payType: null,
  commissionRate: null,
  fixedSalary: null,
  bonusRate: 0,
};

export function mapBootToProfile(boot: DriverBootPayload): DriverProfile | null {
  if (!boot.driver) return null;
  const driver = boot.driver;
  const comp = boot.compensation;
  return {
    driverId: driver.id,
    driverName: driver.name,
    username: driver.username ?? boot.email?.split('@')[0] ?? '',
    phone: driver.phone ?? null,
    iqamaNumber: driver.iqama_number ?? null,
    agreementNotes: driver.agreement_notes ?? null,
    agreementVersion: driver.agreement_version ?? 1,
    agreementAcceptedAt: driver.agreement_accepted_at ?? null,
    agreementAcceptedVersion: driver.agreement_accepted_version ?? null,
    status: driver.status,
    vehicleId: driver.vehicle_id,
    vehicleMake: boot.vehicle?.make ?? '',
    vehicleModel: boot.vehicle?.model ?? '',
    vehiclePlate: boot.vehicle?.plate_number ?? '',
    payType: comp?.compensation_type ?? null,
    commissionRate: comp?.commission_percentage ?? null,
    fixedSalary: comp?.fixed_salary_amount ?? null,
    bonusRate: comp?.bonus_rate ?? 0,
  };
}

/** Schedules non-critical background work once the browser finishes initial paint. */
export function runWhenIdle(fn: () => void, timeoutMs = 600): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: timeoutMs });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(fn, Math.min(350, timeoutMs));
  return () => window.clearTimeout(timer);
}
