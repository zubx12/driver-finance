'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { hydrateFromServer, refreshPaymentStatuses, refreshHandovers } from '@/lib/data/hydrateFromServer';

export interface DriverReminderItem {
  id: string;
  code: string;
  severity: 'warning' | 'danger';
  days_missing: number | null;
  title: string;
  detail: string;
  href: string;
}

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
  reminders: DriverReminderItem[];
  loading: boolean;
  /** Signed in, but no driver record is available: account closed (Left) or not linked. */
  accountClosed: boolean;
  reload: () => void;
}

const CACHE_PREFIX = 'driver_profile_v1:';
const REMINDER_CACHE_PREFIX = 'driver_reminders_v1:';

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

function readCachedReminders(userId: string): DriverReminderItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${REMINDER_CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DriverReminderItem[]) : [];
  } catch {
    return [];
  }
}

function writeCachedReminders(userId: string, reminders: DriverReminderItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${REMINDER_CACHE_PREFIX}${userId}`, JSON.stringify(reminders));
  } catch {
    // Ignore storage errors.
  }
}

export function clearDriverProfileCache() {
  if (typeof window === 'undefined') return;
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith(CACHE_PREFIX) || k.startsWith(REMINDER_CACHE_PREFIX))) {
        toDelete.push(k);
      }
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
  reminders: [],
  loading: true,
  accountClosed: false,
  reload: () => {},
});

let lastBackgroundSyncAt = 0;
const BACKGROUND_SYNC_COOLDOWN_MS = 60_000;

export function DriverProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<DriverProfile>(defaultProfile);
  const [reminders, setReminders] = useState<DriverReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [accountClosed, setAccountClosed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadDriver() {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const localUser = session?.user ?? null;
      const hadCache = Boolean(localUser && readCachedProfile(localUser.id));
      if (localUser) {
        const cached = readCachedProfile(localUser.id);
        if (cached && active) {
          setProfile(cached);
          setReminders(readCachedReminders(localUser.id));
          setAccountClosed(false);
          setLoading(false);
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine && hadCache) {
        return;
      }

      try {
        const res = await fetch('/api/driver/bootstrap');
        if (!active) return;

        if (res.status === 401 || res.status === 403) {
          clearDriverProfileCache();
          window.location.href = '/login/driver';
          return;
        }

        if (!res.ok) {
          if (hadCache) return;
          setLoading(false);
          return;
        }

        const boot = (await res.json()) as {
          driver: {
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
          } | null;
          vehicle: { make: string; model: string; plate_number: string } | null;
          compensation: {
            compensation_type: 'commission' | 'fixed_salary';
            commission_percentage: number | null;
            fixed_salary_amount: number | null;
            bonus_rate: number | null;
          } | null;
          reminders?: DriverReminderItem[];
          email?: string | null;
        };

        if (!boot.driver) {
          clearDriverProfileCache();
          setAccountClosed(true);
          setLoading(false);
          return;
        }

        setAccountClosed(false);
        const driver = boot.driver;
        const comp = boot.compensation;
        const nextProfile: DriverProfile = {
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

        const cacheUserId = localUser?.id ?? driver.id;
        writeCachedProfile(cacheUserId, nextProfile);
        const nextReminders = Array.isArray(boot.reminders) ? boot.reminders : [];
        writeCachedReminders(cacheUserId, nextReminders);

        setProfile(nextProfile);
        setReminders(nextReminders);
        setLoading(false);

        const now = Date.now();
        if (reloadTick > 0 || now - lastBackgroundSyncAt >= BACKGROUND_SYNC_COOLDOWN_MS) {
          lastBackgroundSyncAt = now;
          void Promise.allSettled([
            hydrateFromServer(driver.id),
            refreshPaymentStatuses(driver.id),
            refreshHandovers(driver.id),
          ]).catch((err) => {
            console.warn('[Hydrate] Background sync warning:', err);
          });
        }
      } catch {
        // Network error while offline: keep local cached profile running cleanly.
        if (active) setLoading(false);
      }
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
    <DriverContext.Provider value={{ ...profile, reminders, loading, accountClosed, reload }}>
      {children}
    </DriverContext.Provider>
  );
}

export function useDriver() {
  return useContext(DriverContext);
}
