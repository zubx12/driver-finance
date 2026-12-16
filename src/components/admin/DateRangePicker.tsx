'use client';

import type { ReactNode } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import {
  addDays,
  monthOf,
  previousMonth,
  riyadhToday,
  type DateRange,
} from '@/lib/dates';

type PresetId = 'this_month' | 'last_month' | 'last_7' | 'custom';

function getPresetRanges(today: string): Record<Exclude<PresetId, 'custom'>, DateRange> {
  const thisMonthStart = monthOf(today).start;
  return {
    this_month: { start: thisMonthStart, end: today },
    last_month: previousMonth(today),
    last_7: { start: addDays(today, -6), end: today },
  };
}

function detectPreset(range: DateRange, today: string): PresetId {
  const presets = getPresetRanges(today);
  for (const [id, r] of Object.entries(presets) as [Exclude<PresetId, 'custom'>, DateRange][]) {
    if (range.start === r.start && range.end === r.end) return id;
  }
  return 'custom';
}

export function DateRangePicker({
  range,
  onChange,
  actions,
}: {
  range: DateRange;
  onChange: (next: DateRange) => void;
  actions?: ReactNode;
}) {
  const today = riyadhToday();
  const presets = getPresetRanges(today);
  const activePreset = detectPreset(range, today);

  const handlePresetChange = (value: PresetId) => {
    if (value === 'custom') return;
    onChange(presets[value]);
  };

  const handleStartChange = (value: string) => {
    if (!value) return;
    const clampedEnd = value > range.end ? value : range.end;
    onChange({ start: value, end: clampedEnd > today ? today : clampedEnd });
  };

  const handleEndChange = (value: string) => {
    if (!value) return;
    const clampedStart = value < range.start ? value : range.start;
    onChange({ start: clampedStart, end: value > today ? today : value });
  };

  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Calendar
              className="h-4 w-4 text-navy dark:text-gold absolute left-2.5 pointer-events-none"
              strokeWidth={1.75}
            />
            <select
              aria-label="Period preset"
              value={activePreset}
              onChange={(e) => handlePresetChange(e.target.value as PresetId)}
              className="appearance-none h-9 pl-8 pr-8 rounded-lg border border-line bg-surface text-xs font-semibold text-ink cursor-pointer focus:outline-none focus:ring-2 focus:ring-navy/20"
            >
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="last_7">Last 7 Days</option>
              <option value="custom" disabled={activePreset !== 'custom'}>
                Custom Range
              </option>
            </select>
            <ChevronDown className="h-3.5 w-3.5 text-ink-soft absolute right-2.5 pointer-events-none" />
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={range.start}
              max={today}
              onChange={(e) => handleStartChange(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-navy/20"
            />
            <span className="text-xs text-ink-soft">to</span>
            <input
              type="date"
              aria-label="To date"
              value={range.end}
              min={range.start}
              max={today}
              onChange={(e) => handleEndChange(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-navy/20"
            />
          </div>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
