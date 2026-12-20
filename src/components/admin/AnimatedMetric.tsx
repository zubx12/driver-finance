'use client';

import { useEffect, useRef, useState } from 'react';
import { formatSar } from '@/lib/format';

interface AnimatedMetricProps {
  value: number;
  kind?: 'sar' | 'integer';
  durationMs?: number;
}

/**
 * Smoothly rolls numeric KPI totals using requestAnimationFrame (cubic-out)
 * while respecting `prefers-reduced-motion`.
 */
export function AnimatedMetric({
  value,
  kind = 'sar',
  durationMs = 420,
}: AnimatedMetricProps) {
  const target = Number.isFinite(value) ? value : 0;
  const [displayed, setDisplayed] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === target) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reduced || durationMs <= 0) {
      currentRef.current = target;
      const frame = requestAnimationFrame(() => setDisplayed(target));
      return () => cancelAnimationFrame(frame);
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + (target - startVal) * eased;
      currentRef.current = next;
      setDisplayed(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplayed(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  if (kind === 'integer') {
    return <>{Math.round(displayed).toLocaleString('en-US')}</>;
  }
  return <>{formatSar(Math.round(displayed * 100) / 100)}</>;
}
