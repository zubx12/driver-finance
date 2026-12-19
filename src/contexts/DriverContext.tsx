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

const CACHE_PREFIX = 'driver_profile_v1:';

function readCachedProfile(userId: string): DriverProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DriverProfile;
    return parsed?.driverId ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(userId: string, profile: DriverProfile) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

export function clearDriverProfileCache() {
  if (typeof window === 'undefined') return;
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) toDelete.push(k);
    }
    toDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors.
  }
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

      // Read local session immediately (~0ms) so returning opens can render at once
      // and cold opens can query the driver row in parallel with auth.getUser().
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let user = session?.user ?? null;
      if (user) {
        const cached = readCachedProfile(user.id);
        if (cached && active) {
          setProfile(cached);
          setAccountClosed(false);
          setLoading(false);
        }
      }

      const driverSelect =
        'id, name, username, phone, iqama_number, agreement_notes, agreement_version, agreement_accepted_at, agreement_accepted_version, status, vehicle_id';

      let driver: {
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
      } | null = null;

      if (user) {
        const [userRes, driverRes] = await Promise.all([
          supabase.auth.getUser(),
          supabase.from('drivers').select(driverSelect).eq('linked_auth_id', user.id).single(),
        ]);
        if (userRes.data?.user) {
          user = userRes.data.user;
          driver = driverRes.data;
        } else if (userRes.error && !navigator.onLine) {
          // Offline with valid cached session/profile: keep working offline.
          if (active) setLoading(false);
          return;
        } else if (userRes.error) {
          clearDriverProfileCache();
          window.location.href = '/login/driver';
          return;
        }
      } else {
        const {
          data: { user: verifiedUser },
        } = await supabase.auth.getUser();
        if (!verifiedUser) {
          clearDriverProfileCache();
          window.location.href = '/login/driver';
          return;
        }
        user = verifiedUser;
        const { data: driverData } = await supabase
          .from('drivers')
          .select(driverSelect)
          .eq('linked_auth_id', user.id)
          .single();
        driver = driverData;
      }

      if (!active) return;

      // A driver who has left (or an unlinked account) gets no driver record.
      if (!driver) {
        clearDriverProfileCache();
        setAccountClosed(true);
        setLoading(false);
        return;
      }
      setAccountClosed(false);

      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });

      // Fetch assigned vehicle & compensation in parallel (1 round-trip instead of 2)
      const [vehicleRes, compRes] = driver.vehicle_id
        ? await Promise.all([
            supabase
              .from('vehicles')
              .select('make, model, plate_number')
              .eq('id', driver.vehicle_id)
              .single(),
            supabase
              .from('driver_compensation')
              .select('compensation_type, commission_percentage, fixed_salary_amount, bonus_rate')
              .eq('driver_id', driver.id)
              .eq('vehicle_id', driver.vehicle_id)
              .lte('effective_from', today)
              .or(`effective_to.is.null,effective_to.gt.${today}`)
              .order('effective_from', { ascending: false })
              .limit(1)
              .maybeSingle(),
          ])
        : [{ data: null }, { data: null }];

      if (!active) return;

      const vehicleMake = vehicleRes.data?.make ?? '';
      const vehicleModel = vehicleRes.data?.model ?? '';
      const vehiclePlate = vehicleRes.data?.plate_number ?? '';

      const comp = compRes.data;
      const nextProfile: DriverProfile = {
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
        payType: comp?.compensation_type ?? null,
        commissionRate: comp?.commission_percentage ?? null,
        fixedSalary: comp?.fixed_salary_amount ?? null,
        bonusRate: comp?.bonus_rate ?? 0,
      };

      writeCachedProfile(user.id, nextProfile);
      setProfile(nextProfile);
      // Unblock UI immediately; Dexie useLiveQuery updates rides/expenses/handovers as background sync completes.
      setLoading(false);

      void Promise.allSettled([
        hydrateFromServer(driver.id),
        refreshPaymentStatuses(driver.id),
        refreshHandovers(driver.id),
      ]).catch((err) => {
        console.warn('[Hydrate] Background sync warning:', err);
      });
    }

    void loadDriver();
    return () => {
      active = false;
    };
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
