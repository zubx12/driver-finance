'use client';

import { useEffect } from 'react';
import { WifiOff, RefreshCw, ShieldCheck } from 'lucide-react';

/**
 * Driver portal error boundary.
 * Key UX decision: reassure drivers that their OFFLINE data is completely safe.
 * A driver on the road seeing an error must NOT think they've lost entries.
 */
export default function DriverError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[DriverErrorBoundary]', error);
  }, [error]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-6">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/30">
          <WifiOff className="h-7 w-7 text-gold" strokeWidth={1.75} />
        </div>

        <h2 className="mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Unable to load this page
        </h2>

        <div className="mb-5 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-900 dark:bg-green-950/30">
          <div className="flex items-center justify-center gap-2 text-sm font-medium text-green-700 dark:text-green-400">
            <ShieldCheck className="h-4 w-4" />
            Your offline data is safe
          </div>
          <p className="mt-1 text-xs text-green-600 dark:text-green-500">
            All rides and expenses saved on your phone are still there. Nothing has been lost.
          </p>
        </div>

        <p className="mb-5 text-sm text-zinc-500 dark:text-zinc-400">
          This is usually a temporary connection issue. Try again or check your internet connection.
        </p>

        {error.digest && (
          <p className="mb-4 text-xs text-zinc-400 dark:text-zinc-600">
            Error ID: {error.digest}
          </p>
        )}

        <button
          onClick={reset}
          className="inline-flex items-center gap-2 rounded-lg bg-navy px-5 py-2.5 text-sm font-medium text-white hover:bg-navy-deep"
        >
          <RefreshCw className="h-5 w-5" strokeWidth={1.75} />
          Try again
        </button>
      </div>
    </div>
  );
}
