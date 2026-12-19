'use client';

import { Car, Loader2 } from 'lucide-react';

/**
 * Corporate Navy/Gold processing screen for the Driver App initial load.
 * Shown only while resolving driver session/account on a cold open.
 */
export function DriverLoadingScreen({ label = 'Preparing your day…' }: { label?: string }) {
  return (
    <div className="flex min-h-[78vh] flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-xs flex flex-col items-center text-center space-y-5">
        {/* Emblem + smooth processing ring (data loading screens only) */}
        <div className="relative flex items-center justify-center h-24 w-24">
          <div className="absolute inset-0 rounded-full border-4 border-navy/15 border-t-gold animate-spin" />
          <div className="h-18 w-18 rounded-2xl bg-navy shadow-md flex items-center justify-center">
            <Car className="h-9 w-9 text-gold" strokeWidth={1.75} />
          </div>
        </div>

        <div className="space-y-1">
          <h2 className="text-lg font-bold tracking-tight text-ink">Driver App</h2>
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin text-navy dark:text-gold" />
            {label}
          </p>
        </div>

        {/* Clean layout placeholder cards */}
        <div className="w-full space-y-3 pt-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="h-20 rounded-2xl border border-line bg-surface p-3 flex flex-col justify-between">
              <div className="h-6 w-6 rounded-lg bg-navy/10" />
              <div className="h-3 w-16 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="h-20 rounded-2xl border border-line bg-surface p-3 flex flex-col justify-between">
              <div className="h-6 w-6 rounded-lg bg-navy/10" />
              <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
          <div className="h-16 rounded-2xl bg-navy/90 p-4 flex items-center justify-between">
            <div className="space-y-2">
              <div className="h-2.5 w-20 rounded bg-white/25" />
              <div className="h-4 w-24 rounded bg-white/40" />
            </div>
            <div className="h-8 w-20 rounded-xl bg-gold/90" />
          </div>
        </div>
      </div>
    </div>
  );
}
