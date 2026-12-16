'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Home, History, Settings, BarChart2 } from 'lucide-react';
import { DriverProvider, useDriver } from '@/contexts/DriverContext';
import { SyncStatusBanner } from '@/components/sync/SyncStatusBanner';
import { DriverAccountGate } from '@/components/driver/DriverAccountGate';
import { startSyncEngine } from '@/lib/sync/sync-engine';

/**
 * SyncEngineStarter
 * Pure side-effect component that boots the sync engine once the driver's
 * identity is resolved from Supabase. Placed inside DriverProvider so it
 * has access to driverId and vehicleId.
 */
function SyncEngineStarter() {
  const { driverId, vehicleId, loading } = useDriver();

  useEffect(() => {
    // Runs without a vehicle too: entries then wait on the phone with a clear message.
    if (loading || !driverId) return;
    // startSyncEngine returns a cleanup function — React runs it on unmount
    return startSyncEngine(driverId, vehicleId ?? null);
  }, [driverId, vehicleId, loading]);

  return null;
}

function DriverNav() {
  const pathname = usePathname();
  const isActive = (path: string) => {
    if (path === '/driver') return pathname === '/driver';
    return pathname?.includes(path);
  };
  const cls = (path: string) =>
    `flex flex-col items-center p-2 text-xs font-medium ${
      isActive(path) ? 'text-navy dark:text-gold font-semibold' : 'text-slate-500 dark:text-slate-400'
    }`;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 print:!hidden flex h-[72px] items-center justify-around border-t border-line bg-surface dark:bg-slate-950 dark:border-slate-800 pb-safe">
      <Link href="/driver" className={cls('/driver')}><Home className="mb-1 h-6 w-6" strokeWidth={1.75} />My Day</Link>
      <Link href="/driver/history" className={cls('/history')}><History className="mb-1 h-6 w-6" strokeWidth={1.75} />History</Link>
      <Link href="/driver/summary" className={cls('/summary')}><BarChart2 className="mb-1 h-6 w-6" strokeWidth={1.75} />Summary</Link>
      <Link href="/driver/profile" className={cls('/profile')}><Settings className="mb-1 h-6 w-6" strokeWidth={1.75} />Profile</Link>
    </nav>
  );
}

export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return (
    <DriverProvider>
      {/* Starts sync engine once driver identity is loaded */}
      <SyncEngineStarter />
      <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50">
        {/* Full-featured sync status banner (replaces the old offline-only banner) */}
        <div className="print:hidden"><SyncStatusBanner /></div>
        <main className="flex-1 overflow-y-auto pb-16 pt-0 print:pb-0 print:overflow-visible">
          <DriverAccountGate>{children}</DriverAccountGate>
        </main>
        <DriverNav />
      </div>
    </DriverProvider>
  );
}