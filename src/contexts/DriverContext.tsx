'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { hydrateFromServer, refreshPaymentStatuses, refreshHandovers } from '@/lib/data/hydrateFromServer';

interface DriverProfile {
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

interface DriverContextValue extends DriverProfile {
  loading: boolean;
  /** Signed in, but no driver record is available: account closed (Left) or not linked. */
  accountClosed: boolean;
  reload: () => void;
}

const defaultProfile: DriverProfile = {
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

const DriverContext = createContext<DriverContextValue>({
  ...defaultProfile,
  loading: true,
  accountClosed: false,
  reload: () => {},
});

export function DriverProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<DriverProfile>(defaultProfile);
  const [loading, setLoading] = useState(true);
  const [accountClosed, setAccountClosed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadDriver() {
      const supabase = createClient();

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { window.location.href = '/login'; return; }

    // Get driver record linked to this auth user
    const { data: driver } = await supabase
      .from('drivers')
      .select('id, name, username, phone, iqama_number, agreement_notes, agreement_version, agreement_accepted_at, agreement_accepted_version, status, vehicle_id')
      .eq('linked_auth_id', user.id)
      .single();

    // A driver who has left (or an unlinked account) gets no driver record.
    if (!driver) { setAccountClosed(true); setLoading(false); return; }
    setAccountClosed(false);

    // Get vehicle info if assigned
    let vehicleMake = '', vehicleModel = '', vehiclePlate = '';
    if (driver.vehicle_id) {
      const { data: vehicle } = await supabase
        .from('vehicles')
        .select('make, model, plate_number')
        .eq('id', driver.vehicle_id)
        .single();
      if (vehicle) {
        vehicleMake = vehicle.make;
        vehicleModel = vehicle.model;
        vehiclePlate = vehicle.plate_number;
      }
    }

    // Get compensation model for this vehicle
    let payType: DriverProfile['payType'] = null;
    let commissionRate: number | null = null;
    let fixedSalary: number | null = null;
    let bonusRate = 0;

    // Pay terms keep their history, so pick the ones in force today on the
    // driver's current vehicle (end dates are exclusive).
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
    const { data: comp } = driver.vehicle_id
      ? await supabase
          .from('driver_compensation')
          .select('compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
          .eq('driver_id', driver.id)
          .eq('vehicle_id', driver.vehicle_id)
          .lte('effective_from', today)
          .or(`effective_to.is.null,effective_to.gt.${today}`)
          .order('effective_from', { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null };

    if (comp) {
      payType = comp.compensation_type;
      commissionRate = comp.commission_percentage;
      fixedSalary = comp.fixed_salary_amount;
      bonusRate = comp.bonus_rate ?? 0;
    }

    setProfile({
      driverId: driver.id,
      driverName: driver.name,
      username: driver.username ?? user.email?.split('@')[0] ?? '',
      phone: driver.phone ?? null,
      iqamaNumber: driver.iqama_number ?? null,
      agreementNotes: driver.agreement_notes ?? null,
      agreementVersion: driver.agreement_version ?? 1,
      agreementAcceptedAt: driver.agreement_accepted_at ?? null,
      agreementAcceptedVersion: driver.agreement_accepted_version ?? null,
      status: driver.status,
      vehicleId: driver.vehicle_id,
      vehicleMake,
      vehicleModel,
      vehiclePlate,
      payType,
      commissionRate,
      fixedSalary,
      bonusRate,
    });

    // Hydrate Dexie from Supabase if this is a fresh login (empty IndexedDB)
    try {
      await hydrateFromServer(driver.id);
      // Always refresh payment statuses (even if Dexie already had data)
      await refreshPaymentStatuses(driver.id);
      // Office decisions on cash handovers (confirmed / disputed).
      await refreshHandovers(driver.id);
    } catch (err) {
      console.warn('[Hydrate] Failed to pull server data into Dexie:', err);
    }

    if (active) setLoading(false);
    }
    void loadDriver();
    return () => { active = false; };
  }, [reloadTick]);

  const reload = () => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  };

  return (
    <DriverContext.Provider value={{ ...profile, loading, accountClosed, reload }}>
      {children}
    </DriverContext.Provider>
  );
}

export function useDriver() {
  return useContext(DriverContext);
}