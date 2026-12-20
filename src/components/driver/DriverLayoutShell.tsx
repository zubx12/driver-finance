'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Home, Clock, Wallet, User } from 'lucide-react';
import { DriverProvider, useDriver } from '@/contexts/DriverContext';
import { SyncStatusBanner } from '@/components/sync/SyncStatusBanner';
import { DriverAccountGate } from '@/components/driver/DriverAccountGate';
import { startSyncEngine } from '@/lib/sync/sync-engine';
import type { DriverBootPayload } from '@/lib/driver/boot';

/**
 * Starts the offline sync engine once the driver's identity is resolved.
 */
function SyncEngineStarter() {
  const { driverId, vehicleId, loading } = useDriver();

  useEffect(() => {
    if (loading || !driverId) return;
    return startSyncEngine(driverId, vehicleId ?? null);
  }, [driverId, vehicleId, loading]);

  return null;
}

function DriverNav() {
  const pathname = usePathname();
  const isActive = (path: string) => {
    if (path === '/driver') return pathname === '/driver';
    return pathname?.startsWith(path);
  };
  const cls = (path: string) =>
    `flex flex-col items-center justify-center gap-1 flex-1 h-full text-xs cursor-pointer ${
      isActive(path)
        ? 'text-navy dark:text-gold font-bold'
        : 'text-slate-500 dark:text-slate-400 font-medium'
    }`;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 print:!hidden border-t border-line bg-surface dark:bg-slate-950 dark:border-slate-800 pb-safe">
      <div className="mx-auto flex h-[72px] max-w-md items-center justify-around">
        <Link href="/driver" className={cls('/driver')}>
          <Home className="h-7 w-7" strokeWidth={isActive('/driver') ? 2.25 : 1.75} />
          Home
        </Link>
        <Link href="/driver/history" className={cls('/driver/history')}>
          <Clock className="h-7 w-7" strokeWidth={isActive('/driver/history') ? 2.25 : 1.75} />
          History
        </Link>
        <Link href="/driver/cash" className={cls('/driver/cash')}>
          <Wallet className="h-7 w-7" strokeWidth={isActive('/driver/cash') ? 2.25 : 1.75} />
          Cash
        </Link>
        <Link href="/driver/profile" className={cls('/driver/profile')}>
          <User className="h-7 w-7" strokeWidth={isActive('/driver/profile') ? 2.25 : 1.75} />
          Profile
        </Link>
      </div>
    </nav>
  );
}

export function DriverLayoutShell({
  children,
  initialUserId,
  initialBoot,
}: {
  children: ReactNode;
  initialUserId?: string | null;
  initialBoot?: DriverBootPayload | null;
}) {
  return (
    <DriverProvider initialUserId={initialUserId} initialBoot={initialBoot}>
      <SyncEngineStarter />
      <div className="flex min-h-screen flex-col bg-canvas dark:bg-zinc-950 text-ink dark:text-zinc-50">
        <div className="print:hidden">
          <SyncStatusBanner />
        </div>
        <main className="mx-auto w-full max-w-md flex-1 overflow-y-auto pb-24 pt-0 print:max-w-none print:pb-0 print:overflow-visible">
          <DriverAccountGate>{children}</DriverAccountGate>
        </main>
        <DriverNav />
      </div>
    </DriverProvider>
  );
}
