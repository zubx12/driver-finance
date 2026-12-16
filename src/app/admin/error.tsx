'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/**
 * Admin portal error boundary.
 * Admins are power users — give them the error details and a clear retry path.
 */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[AdminErrorBoundary]', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 dark:bg-red-950/30">
          <AlertTriangle className="h-7 w-7 text-red-500" />
        </div>

        <h2 className="mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Dashboard error
        </h2>

        <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
          Something went wrong loading this section. Try again or refresh the page.
        </p>

        {/* Show the actual error message to admins — they can report it */}
        <div className="mb-5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-left dark:border-zinc-800 dark:bg-zinc-900">
          <p className="mb-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Error details
          </p>
          <p className="text-xs text-red-600 dark:text-red-400">
            {error.message || 'Unknown error'}
          </p>
          {error.digest && (
            <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-600">
              Digest: {error.digest}
            </p>
          )}
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-lg bg-navy px-5 py-2.5 text-sm font-medium text-white hover:bg-navy-deep"
          >
            <RefreshCw className="h-5 w-5" strokeWidth={1.75} />
            Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            Refresh page
          </button>
        </div>
      </div>
    </div>
  );
}
