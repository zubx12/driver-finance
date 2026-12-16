'use client';

import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { formatSar } from '@/lib/format';

interface ChartPoint { date: string; revenue: number; expenses: number; }

/** 500 -> "500", 2,500 -> "2.5k", 48,000 -> "48k" (no "0k" for small amounts). */
export function axisAmount(v: number): string {
  const a = Math.abs(v);
  if (a < 1000) return String(Math.round(v));
  const k = v / 1000;
  return `${Number.isInteger(k) || a >= 10000 ? Math.round(k) : k.toFixed(1)}k`;
}

export default function RevenueChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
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
        <CartesianGrid strokeDasharray="3 3" className="stroke-slate-200 dark:stroke-slate-800" />
        <XAxis dataKey="date" tick={{ fontSize: 11 }} className="text-slate-500" />
        <YAxis tick={{ fontSize: 11 }} className="text-slate-500" width={48} tickFormatter={axisAmount} />
        <Tooltip formatter={(value) => formatSar(Number(value))} />
        <Area isAnimationActive={false} type="monotone" dataKey="revenue" stroke="#0F294A" strokeWidth={2.5} fill="url(#colorRevenue)" name="Revenue" />
        <Area isAnimationActive={false} type="monotone" dataKey="expenses" stroke="#B91C1C" strokeWidth={2} fill="url(#colorExpenses)" name="Vehicle expenses" />
      </AreaChart>
    </ResponsiveContainer>
  );
}