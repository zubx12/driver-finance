'use client';

import { useEffect, useRef } from 'react';
import { AlertCircle } from 'lucide-react';

/**
 * High-contrast inline validation alert for driver mobile forms.
 * Scrolls into view automatically when shown so missed fields near the bottom
 * or top of long forms are never unnoticed.
 */
export function DriverFormAlert({
  message,
  title = 'Check before saving',
}: {
  message: string | null;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (message && ref.current) {
      ref.current.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  }, [message]);

  if (!message) return null;

  return (
    <div
      ref={ref}
      role="alert"
      className="flex items-start gap-3 rounded-2xl border border-danger/30 border-l-4 border-l-danger bg-red-50 dark:bg-red-950/30 p-3.5 text-ink shadow-xs"
    >
      <div className="h-9 w-9 rounded-xl bg-danger/15 text-danger flex items-center justify-center shrink-0">
        <AlertCircle className="h-5 w-5" strokeWidth={2.25} />
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-xs font-bold uppercase tracking-wider text-danger">{title}</p>
        <p className="text-sm font-medium text-ink dark:text-zinc-100 mt-0.5 leading-snug">
          {message}
        </p>
      </div>
    </div>
  );
}
