'use client';

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { hydrateFromServer, refreshPaymentStatuses, refreshHandovers } from '@/lib/data/hydrateFromServer';
import {
  defaultDriverProfile,
  mapBootToProfile,
  runWhenIdle,
  type DriverBootPayload,
  type DriverProfile,
  type DriverReminderItem,
} from '@/lib/driver/boot';

export type { DriverReminderItem, DriverProfile };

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

const DriverContext = createContext<DriverContextValue>({
  ...defaultDriverProfile,
  reminders: [],
  loading: true,
  accountClosed: false,
  reload: () => {},
});

let lastBackgroundSyncAt = 0;
const BACKGROUND_SYNC_COOLDOWN_MS = 60_000;

export function DriverProvider({
  children,
  initialUserId = null,
  initialBoot = null,
}: {
  children: ReactNode;
  initialUserId?: string | null;
  initialBoot?: DriverBootPayload | null;
}) {
  const initialMapped = initialBoot ? mapBootToProfile(initialBoot) : null;
  const initialClosed = Boolean(initialBoot && !initialBoot.driver);

  const [profile, setProfile] = useState<DriverProfile>(initialMapped ?? defaultDriverProfile);
  const [reminders, setReminders] = useState<DriverReminderItem[]>(() =>
    initialUserId ? readCachedReminders(initialUserId) : []
  );
  const [loading, setLoading] = useState<boolean>(!initialBoot);
  const [accountClosed, setAccountClosed] = useState<boolean>(initialClosed);
  const [reloadTick, setReloadTick] = useState(0);
  const usedInitialRef = useRef(Boolean(initialBoot));

  useEffect(() => {
    let active = true;
    let cancelIdle: (() => void) | undefined;

    function scheduleBackgroundWork(driverId: string, cacheUserId: string, forceSync: boolean) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      cancelIdle = runWhenIdle(() => {
        if (!active) return;

        // Non-blocking reminders fetch (never delays Home screen paint)
        void createClient()
          .rpc('get_driver_reminders')
          .then(({ data, error }) => {
            if (!active || error || !Array.isArray(data)) return;
            const list = data as DriverReminderItem[];
            writeCachedReminders(cacheUserId, list);
            setReminders(list);
          });

        const now = Date.now();
        if (forceSync || now - lastBackgroundSyncAt >= BACKGROUND_SYNC_COOLDOWN_MS) {
          lastBackgroundSyncAt = now;
          void Promise.allSettled([
            hydrateFromServer(driverId),
            refreshPaymentStatuses(driverId),
            refreshHandovers(driverId),
          ]).catch((err) => {
            console.warn('[Hydrate] Background sync warning:', err);
          });
        }
      });
    }

    async function loadDriver() {
      // Fast path: server layout already hydrated profile in 1 RPC during SSR.
      if (usedInitialRef.current && reloadTick === 0 && initialBoot) {
        usedInitialRef.current = false;
        const mapped = mapBootToProfile(initialBoot);
        if (!mapped) {
          clearDriverProfileCache();
          return;
        }
        const cacheKeyId = initialUserId ?? mapped.driverId;
        writeCachedProfile(cacheKeyId, mapped);
        scheduleBackgroundWork(mapped.driverId, cacheKeyId, false);
        return;
      }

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

        const boot = (await res.json()) as DriverBootPayload;
        const nextProfile = mapBootToProfile(boot);

        if (!nextProfile) {
          clearDriverProfileCache();
          setAccountClosed(true);
          setLoading(false);
          return;
        }

        const cacheUserId = localUser?.id ?? nextProfile.driverId;
        writeCachedProfile(cacheUserId, nextProfile);

        setAccountClosed(false);
        setProfile(nextProfile);
        setLoading(false);

        scheduleBackgroundWork(nextProfile.driverId, cacheUserId, reloadTick > 0);
      } catch {
        // Network error while offline: keep local cached profile running cleanly.
        if (active) setLoading(false);
      }
    }

    void loadDriver();
    return () => {
      active = false;
      cancelIdle?.();
    };
  }, [reloadTick, initialBoot, initialUserId]);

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
