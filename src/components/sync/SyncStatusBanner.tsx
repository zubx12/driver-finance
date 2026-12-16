'use client';

/**
 * SyncStatusBanner.tsx
 *
 * Slim, plain-English top status bar for the driver app:
 *  - Hidden  when online & synced
 *  - Navy    when uploading
 *  - Red     when an entry needs attention
 *  - Amber   when offline or waiting to upload
 *  - Green   briefly right after upload finishes
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSyncStatus } from '@/lib/sync/use-sync-status';
import { runSync } from '@/lib/sync/sync-engine';
import { WifiOff, RefreshCw, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function SyncStatusBanner() {
  const { pendingCount, failedCount, isSyncing, lastSyncedAt, lastError } = useSyncStatus();
  const isOnline = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [showSuccess, setShowSuccess] = useState(false);
  const prevSyncedRef = useRef<Date | null>(null);

  useEffect(() => {
    if (lastSyncedAt && lastSyncedAt !== prevSyncedRef.current) {
      prevSyncedRef.current = lastSyncedAt;
      if (pendingCount === 0 && failedCount === 0 && !lastError) {
        const showTimer = setTimeout(() => setShowSuccess(true), 0);
        const hideTimer = setTimeout(() => setShowSuccess(false), 3000);
        return () => {
          clearTimeout(showTimer);
          clearTimeout(hideTimer);
        };
      }
    }
  }, [lastSyncedAt, pendingCount, failedCount, lastError]);

  if (isSyncing) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-navy text-white text-xs font-semibold py-2">
        <Loader2 className="h-4 w-4 animate-spin text-gold" />
        Saving {pendingCount > 0 ? `${pendingCount} item${pendingCount > 1 ? 's' : ''}` : ''}…
      </div>
    );
  }

  if (failedCount > 0) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-danger text-white text-xs font-semibold py-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>{failedCount} item{failedCount > 1 ? 's' : ''} not saved</span>
        <Link href="/driver/history" className="ml-1 underline underline-offset-2">
          Check
        </Link>
      </div>
    );
  }

  if (lastError) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-warning text-white text-xs font-semibold py-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>Upload failed</span>
        <button onClick={() => runSync(true)} className="ml-1 underline underline-offset-2 cursor-pointer">
          Try again
        </button>
      </div>
    );
  }

  if (!isOnline) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-warning text-white text-xs font-semibold py-2">
        <WifiOff className="h-4 w-4 shrink-0" />
        Offline — saved on phone
        {pendingCount > 0 && (
          <span className="bg-white/20 px-2 py-0.5 rounded-full">
            {pendingCount}
          </span>
        )}
      </div>
    );
  }

  if (pendingCount > 0) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-warning text-white text-xs font-semibold py-2">
        <RefreshCw className="h-4 w-4 shrink-0" />
        {pendingCount} waiting to upload…
      </div>
    );
  }

  if (showSuccess) {
    return (
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 bg-success text-white text-xs font-semibold py-2">
        <CheckCircle2 className="h-4 w-4" />
        Saved
      </div>
    );
  }

  return null;
}
