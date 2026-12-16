'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db/dexie';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PlusCircle, Receipt, Car, Wallet, FileText, ArrowDownToLine, ArrowUpFromLine, Users, AlertTriangle, ShieldAlert } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDriver } from '@/contexts/DriverContext';
import { useMyExpenses, useMyHandovers, useMyRides } from '@/lib/db/use-my-entries';
import { createClient } from '@/lib/supabase/client';
import { addDays, riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import {
  calculateCashInHand,
  calculateTotalRevenue,
  calculateCashRevenue,
  calculateVoucherRevenue,
  calculateTotalExpenses,
  calculateCashExpenses,
  calculateOutstandingVouchers,
  calculateOutstandingAdvances,
} from '@/lib/finance-service';

interface DriverReminder {
  id: string;
  code: string;
  severity: 'warning' | 'danger';
  days_missing: number | null;
  title: string;
  detail: string;
  href: string;
}

export default function DriverDashboard() {
  const { driverId, driverName, vehicleMake, vehicleModel, vehiclePlate, vehicleId, loading } = useDriver();
  const [period, setPeriod] = useState('Today');
  const [serverReminders, setServerReminders] = useState<DriverReminder[]>([]);

  useEffect(() => {
    if (!driverId) return;
    let active = true;
    createClient()
      .rpc('get_driver_reminders')
      .then(({ data, error }) => {
        if (active && !error && Array.isArray(data)) {
          setServerReminders(data as DriverReminder[]);
        }
      });
    return () => { active = false; };
  }, [driverId]);

  const allRides     = useMyRides() ?? [];
  const allExpenses  = useMyExpenses() ?? [];
  const allHandovers = useMyHandovers() ?? [];
  const allAdvances  = useLiveQuery(() => db.advances.toArray(), [], []);

  const filterByPeriod = (itemDate: string) => {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
    const d = new Date(itemDate);
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Riyadh' }));
    switch (period) {
      case 'Today':      return itemDate === todayStr;
      case 'This Week':  return d >= new Date(now.getTime() - 7 * 86400000);
      case 'This Month': return d >= new Date(now.getFullYear(), now.getMonth(), 1);
      case 'This Year':  return d >= new Date(now.getFullYear(), 0, 1);
      default:           return true;
    }
  };

  const filteredRides    = allRides.filter(r => filterByPeriod(r.date));
  const filteredExpenses = allExpenses.filter(e => filterByPeriod(e.date));

  const cashInHand        = calculateCashInHand(allRides, allExpenses, allHandovers);
  const totalRevenue      = calculateTotalRevenue(filteredRides);
  const cashRevenue       = calculateCashRevenue(filteredRides);
  const voucherRevenue    = calculateVoucherRevenue(filteredRides);
  const totalExpenses     = calculateTotalExpenses(filteredExpenses);
  const cashExpenses      = calculateCashExpenses(filteredExpenses);
  const voucherOutstanding = calculateOutstandingVouchers(allRides);
  const advanceOutstanding = calculateOutstandingAdvances(allAdvances);

  // If the driver already logged an offline/synced ride in the last 2 days locally, hide stale ride reminders.
  const recentCutoff = addDays(riyadhToday(), -2);
  const hasRecentLocalRide = allRides.some((r) => r.date >= recentCutoff);
  const activeReminders = serverReminders.filter((r) => {
    if ((r.code === 'NO_RIDES_3D' || r.code === 'NO_RIDES_5D') && hasRecentLocalRide) return false;
    return true;
  });
  const missingReceiptLocal = allExpenses.filter(
    (e) => e.syncStatus === 'failed' || (e.syncStatus === 'pending' && !e.receiptImageBase64)
  );

  const firstName = driverName ? driverName.split(' ')[0] : 'Driver';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';

  if (loading) return <div className="p-4 text-zinc-400 text-sm">Loading...</div>;

  return (
    <div className="p-4 space-y-6">
      <header className="pt-4 space-y-2">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold tracking-tight">{greeting}, {firstName}</h1>
        </div>
        <div className="flex justify-between items-center">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
          <div className="w-32">
            <Select value={period} onValueChange={val => val && setPeriod(val)}>
              <SelectTrigger size="sm" className="bg-white dark:bg-zinc-900"><SelectValue placeholder="Period" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Today">Today</SelectItem>
                <SelectItem value="This Week">This Week</SelectItem>
                <SelectItem value="This Month">This Month</SelectItem>
                <SelectItem value="This Year">This Year</SelectItem>
                <SelectItem value="All Time">All Time</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </header>

      {/* Active Vehicle */}
      {vehicleId ? (
        <div className="bg-navy/5 dark:bg-slate-900 rounded-xl p-3 flex items-center gap-3 border border-navy/15 dark:border-slate-800">
          <div className="bg-navy p-2.5 rounded-lg">
            <Car className="h-6 w-6 text-gold" strokeWidth={1.75} />
          </div>
          <div>
            <p className="font-semibold text-sm text-navy dark:text-white">{vehicleMake} {vehicleModel}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{vehiclePlate}</p>
          </div>
        </div>
      ) : (
        <div className="bg-amber-50 dark:bg-amber-950/30 rounded-xl p-3 flex items-center gap-3 border border-amber-100 dark:border-amber-900/50">
          <Car className="h-5 w-5 text-amber-500" />
          <p className="text-sm text-amber-700 dark:text-amber-400">No vehicle assigned yet — contact your admin.</p>
        </div>
      )}

      {/* Active Driver Reminders & Receipt Danger Alerts */}
      {(activeReminders.length > 0 || missingReceiptLocal.length > 0) && (
        <div className="space-y-2.5">
          {missingReceiptLocal.length > 0 && (
            <Link
              href="/driver/expenses"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-danger dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
            >
              <ShieldAlert className="h-6 w-6 shrink-0 mt-0.5" strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">
                  Danger: {missingReceiptLocal.length} expense{missingReceiptLocal.length > 1 ? 's' : ''} failed to sync or missing receipt photo
                </p>
                <p className="text-xs mt-0.5 opacity-90">
                  Open Expenses to inspect failed entries and re-attach a valid receipt photo.
                </p>
              </div>
            </Link>
          )}
          {activeReminders.map((rem) => {
            const isDanger = rem.severity === 'danger';
            return (
              <Link
                key={rem.id}
                href={rem.href}
                className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                  isDanger
                    ? 'border-red-200 bg-red-50 text-danger dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400'
                    : 'border-amber-200 bg-amber-50 text-warning dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-gold'
                }`}
              >
                {isDanger ? (
                  <ShieldAlert className="h-6 w-6 shrink-0 mt-0.5" strokeWidth={1.75} />
                ) : (
                  <AlertTriangle className="h-6 w-6 shrink-0 mt-0.5" strokeWidth={1.75} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{rem.title}</p>
                  <p className="text-xs mt-0.5 opacity-90">{rem.detail}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-3">
        <Link href="/driver/add-ride">
          <Button className="w-full h-14 bg-navy hover:bg-navy-deep text-white rounded-xl shadow-sm text-sm font-semibold gap-2.5">
            <PlusCircle className="h-6 w-6" strokeWidth={1.75} />Add Ride
          </Button>
        </Link>
        <Link href="/driver/expenses">
          <Button variant="outline" className="w-full h-14 rounded-xl shadow-sm text-sm font-semibold gap-2.5 border-line bg-surface text-navy dark:border-slate-800 dark:text-slate-100">
            <Receipt className="h-6 w-6" strokeWidth={1.75} />Expenses
          </Button>
        </Link>
      </div>

      {/* Financial Overview */}
      <div className="space-y-3">
        <div className="flex justify-between items-end">
          <h2 className="text-lg font-semibold tracking-tight">Financial Overview</h2>
          <span className="text-xs text-zinc-500 uppercase font-medium">{period}</span>
        </div>

        <Link href="/driver/cash" className="block">
          <Card className="border-navy bg-navy text-white shadow-sm relative overflow-hidden">
            <div className="absolute right-0 top-0 opacity-10"><Wallet className="w-24 h-24 -mr-4 -mt-4" /></div>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-medium text-slate-200 flex justify-between items-center">
                Expected Cash in Hand<span className="bg-white/15 text-gold px-2.5 py-0.5 rounded text-xs font-semibold">Wallet &rarr;</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-3xl font-bold tabular-nums">{formatSar(cashInHand)}</div>
            </CardContent>
          </Card>
        </Link>

        <div className="grid grid-cols-2 gap-3">
          <Card className="border-zinc-200 dark:border-zinc-800">
            <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-zinc-500 flex gap-1 items-center"><ArrowDownToLine className="w-3 h-3 text-emerald-500" />Total Revenue</CardTitle></CardHeader>
            <CardContent className="p-3 pt-0"><div className="text-lg font-bold tabular-nums">{formatSar(totalRevenue)}</div></CardContent>
          </Card>
          <Card className="border-zinc-200 dark:border-zinc-800">
            <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-zinc-500 flex gap-1 items-center"><ArrowUpFromLine className="w-3 h-3 text-rose-500" />Total Expenses</CardTitle></CardHeader>
            <CardContent className="p-3 pt-0"><div className="text-lg font-bold tabular-nums">{formatSar(totalExpenses)}</div></CardContent>
          </Card>
          <Card className="border-emerald-100 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-900/50">
            <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Cash Revenue</CardTitle></CardHeader>
            <CardContent className="p-3 pt-0"><div className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-500">{formatSar(cashRevenue)}</div></CardContent>
          </Card>
          <Card className="border-rose-100 bg-rose-50/50 dark:bg-rose-950/20 dark:border-rose-900/50">
            <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-rose-700 dark:text-rose-400">Cash Expenses</CardTitle></CardHeader>
            <CardContent className="p-3 pt-0"><div className="text-lg font-bold tabular-nums text-rose-700 dark:text-rose-500">{formatSar(cashExpenses)}</div></CardContent>
          </Card>
          <Link href="/driver/vouchers" className="block h-full">
            <Card className="border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-900/50 h-full">
              <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-amber-700 dark:text-amber-400 flex gap-1 items-center"><FileText className="w-3 h-3" />Voucher Revenue</CardTitle></CardHeader>
              <CardContent className="p-3 pt-0">
                <div className="text-lg font-bold tabular-nums text-amber-700 dark:text-amber-500">{formatSar(voucherRevenue)}</div>
                <div className="text-[10px] mt-1 text-amber-600 dark:text-amber-500 font-medium">Outstanding: {formatSar(voucherOutstanding)} &rarr;</div>
              </CardContent>
            </Card>
          </Link>
          <Card className="border-blue-100 bg-blue-50/50 dark:bg-blue-950/20 dark:border-blue-900/50">
            <CardHeader className="p-3 pb-1"><CardTitle className="text-xs font-medium text-blue-700 dark:text-blue-400 flex gap-1 items-center"><Users className="w-3 h-3" />Advance Outstanding</CardTitle></CardHeader>
            <CardContent className="p-3 pt-0"><div className="text-lg font-bold tabular-nums text-blue-700 dark:text-blue-500">{formatSar(advanceOutstanding)}</div></CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}