'use client';

import { useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { formatSar } from '@/lib/format';

interface ChartPoint {
  date: string;
  revenue: number;
  expenses: number;
}

/** 500 -> "500", 2,500 -> "2.5k", 48,000 -> "48k" (no "0k" for small amounts). */
export function axisAmount(v: number): string {
  const a = Math.abs(v);
  if (a < 1000) return String(Math.round(v));
  const k = v / 1000;
  return `${Number.isInteger(k) || a >= 10000 ? Math.round(k) : k.toFixed(1)}k`;
}

function CustomChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string; value?: number; color?: string; name?: string }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const rev = Number(payload.find((p) => p.dataKey === 'revenue')?.value ?? 0);
  const exp = Number(payload.find((p) => p.dataKey === 'expenses')?.value ?? 0);
  const net = rev - exp;

  return (
    <div className="rounded-xl border border-navy/20 bg-navy px-3.5 py-2.5 text-white shadow-lg text-xs space-y-1.5 min-w-[175px]">
      <p className="font-bold text-gold tracking-wide uppercase text-[10px]">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-white/80">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.dataKey === 'revenue' ? '#38BDF8' : '#F87171' }}
              />
              {entry.name}
            </span>
            <span className="font-bold tabular-nums">{formatSar(Number(entry.value ?? 0))}</span>
          </div>
        ))}
        {payload.length === 2 && (
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/15">
            <span className="text-white/75">Net</span>
            <span
              className={`font-bold tabular-nums ${
                net >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {formatSar(net)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RevenueChart({ data }: { data: ChartPoint[] }) {
  const [showRevenue, setShowRevenue] = useState(true);
  const [showExpenses, setShowExpenses] = useState(true);

  const toggleRevenue = () => {
    if (showRevenue && !showExpenses) return;
    setShowRevenue((v) => !v);
  };

  const toggleExpenses = () => {
    if (showExpenses && !showRevenue) return;
    setShowExpenses((v) => !v);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2 px-4">
        <button
          type="button"
          onClick={toggleRevenue}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
            showRevenue
              ? 'border-navy/25 bg-navy/5 text-navy dark:border-sky-400/30 dark:bg-sky-950/30 dark:text-sky-300'
              : 'border-line text-slate-400 opacity-60'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-navy dark:bg-sky-400" />
          Revenue
        </button>
        <button
          type="button"
          onClick={toggleExpenses}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
            showExpenses
              ? 'border-rose-200 bg-rose-50/70 text-danger dark:border-rose-800/50 dark:bg-rose-950/30 dark:text-red-400'
              : 'border-line text-slate-400 opacity-60'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-danger dark:bg-red-400" />
          Vehicle Expenses
        </button>
      </div>

      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 6, right: 14, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0F294A" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#0F294A" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="colorExpenses" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#B91C1C" stopOpacity={0.18} />
              <stop offset="95%" stopColor="#B91C1C" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-slate-200 dark:stroke-slate-800" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            className="text-slate-500"
          />
          <YAxis
            tick={{ fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            className="text-slate-500"
            width={48}
            domain={[0, 'auto']}
            tickFormatter={axisAmount}
          />
          <Tooltip content={<CustomChartTooltip />} />
          {showRevenue && (
            <Area
              isAnimationActive
              animationDuration={550}
              animationEasing="ease-out"
              type="monotone"
              dataKey="revenue"
              stroke="#0F294A"
              strokeWidth={2.5}
              fill="url(#colorRevenue)"
              activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF', fill: '#0F294A' }}
              name="Revenue"
            />
          )}
          {showExpenses && (
            <Area
              isAnimationActive
              animationDuration={550}
              animationEasing="ease-out"
              type="monotone"
              dataKey="expenses"
              stroke="#B91C1C"
              strokeWidth={2}
              fill="url(#colorExpenses)"
              activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF', fill: '#B91C1C' }}
              name="Vehicle Expenses"
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
