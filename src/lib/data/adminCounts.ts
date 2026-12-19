'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// What is waiting for the office (get_admin_nav_counts), shown on the menu and
// on the Inbox / Vouchers tabs. One shared request: the menu and the tabs use
// the same answer, which is kept for a minute and refreshed every 3 minutes
// or when the window regains focus. (It used to be fetched again on every
// click, a round trip to the database each time.)

export interface AdminCounts {
  inbox: number;
  handovers: number;
  expenses: number;
  corrections: number;
  vouchers_outstanding: number;
}

const FRESH_MS = 60_000;
const REFRESH_MS = 180_000;

let cached: AdminCounts | null = null;
let cachedAt = 0;
let inFlight: Promise<AdminCounts | null> | null = null;
const listeners = new Set<(c: AdminCounts) => void>();

function load(force = false): Promise<AdminCounts | null> {
  if (!force && cached && Date.now() - cachedAt < FRESH_MS) return Promise.resolve(cached);
  if (inFlight) return inFlight;
  inFlight = Promise.resolve(createClient().rpc('get_admin_nav_counts'))
    .then(({ data, error }) => {
      // Counts are a convenience: if they fail, the menu simply shows none.
      if (!error && data) {
        cached = data as AdminCounts;
        cachedAt = Date.now();
        listeners.forEach(l => l(cached!));
      }
      return cached;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

/** Populate cached nav counts from a combined bootstrap fetch. */
export function primeAdminCounts(next: AdminCounts | null): void {
  if (!next) return;
  cached = next;
  cachedAt = Date.now();
  listeners.forEach(l => l(cached!));
}

/** Ask for fresh counts now (e.g. after confirming a handover). */
export function refreshAdminCounts(): void {
  void load(true);
}

export function useAdminCounts(): AdminCounts | null {
  const [counts, setCounts] = useState<AdminCounts | null>(cached);

  useEffect(() => {
    listeners.add(setCounts);
    void load();
    const timer = setInterval(() => void load(true), REFRESH_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      listeners.delete(setCounts);
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return counts;
}
