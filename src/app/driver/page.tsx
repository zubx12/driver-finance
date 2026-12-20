'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PlusCircle,
  Receipt,
  Car,
  Wallet,
  FileText,
  AlertTriangle,
  ShieldAlert,
  ChevronRight,
  ArrowUpFromLine,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useDriver } from '@/contexts/DriverContext';
import { runWhenIdle } from '@/lib/driver/boot';
import { DriverLoadingScreen } from '@/components/driver/DriverLoadingScreen';
import { PushReminderOptIn } from '@/components/driver/PushReminderOptIn';
import { useMyExpenses, useMyHandovers, useMyRides } from '@/lib/db/use-my-entries';
import { addDays, riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import {
  calculateCashInHand,
  calculateTotalRevenue,
  calculateTotalExpenses,
  calculateOutstandingVouchers,
} from '@/lib/finance-service';

export default function DriverDashboard() {
  const router = useRouter();
  const {
    driverId,
    driverName,
    vehicleMake,
    vehicleModel,
    vehiclePlate,
    vehicleId,
    reminders: serverReminders,
    loading,
  } = useDriver();

  // Warm secondary driver routes after initial paint during idle time.
  useEffect(() => {
    if (!driverId) return;
    return runWhenIdle(() => {
      router.prefetch('/driver/add-ride');
      router.prefetch('/driver/add-expense');
      router.prefetch('/driver/history');
      router.prefetch('/driver/cash');
    }, 1000);
  }, [driverId, router]);

  const allRides = useMyRides() ?? [];
  const allExpenses = useMyExpenses() ?? [];
  const allHandovers = useMyHandovers() ?? [];

  const todayStr = riyadhToday();
  const todayRides = allRides.filter((r) => r.date === todayStr);
  const todayExpenses = allExpenses.filter((e) => e.date === todayStr);

  const cashInHand = calculateCashInHand(allRides, allExpenses, allHandovers);
  const todayRevenue = calculateTotalRevenue(todayRides);
  const todayExpenseTotal = calculateTotalExpenses(todayExpenses);
  const voucherOutstanding = calculateOutstandingVouchers(allRides);

  // Hide stale missing-ride alerts if the driver already logged locally in the last 2 days.
  const recentCutoff = addDays(todayStr, -2);
  const hasRecentLocalRide = allRides.some((r) => r.date >= recentCutoff);
  const activeReminders = serverReminders.filter((r) => {
    if ((r.code === 'NO_RIDES_3D' || r.code === 'NO_RIDES_5D') && hasRecentLocalRide) return false;
    return true;
  });

  const missingReceiptLocal = allExpenses.filter(
    (e) => e.syncStatus === 'failed' || (e.syncStatus === 'pending' && !e.receiptImageBase64),
  );

  // Merge today's rides + expenses newest-first so the driver sees what they just logged.
  const todayFeed = [
    ...todayRides.map((r) => ({
      id: r.id,
      kind: 'ride' as const,
      title: r.route
        ? `${r.revenueType === 'CASH' ? 'Cash' : 'Voucher'} · ${r.route}`
        : r.revenueType === 'CASH'
          ? 'Cash Ride'
          : r.payerName || 'Voucher Ride',
      amount: r.amount,
      createdAt: r.createdAt,
      status: r.syncStatus,
    })),
    ...todayExpenses.map((e) => ({
      id: e.id,
      kind: 'expense' as const,
      title: e.category,
      amount: e.amount,
      createdAt: e.createdAt,
      status: e.syncStatus,
    })),
  ]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6);

  const firstName = driverName ? driverName.split(' ')[0] : 'Driver';

  if (loading) {
    return <DriverLoadingScreen />;
  }

  return (
    <div className="p-4 space-y-4">
      {/* Greeting + Car */}
      <header className="pt-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink truncate">
            Hi, {firstName}
          </h1>
          <p className="text-xs text-ink-soft">
            {new Date().toLocaleDateString('en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              timeZone: 'Asia/Riyadh',
            })}
          </p>
        </div>

        {vehicleId ? (
          <Link
            href="/driver/profile"
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-navy dark:text-white shrink-0"
          >
            <Car className="h-4 w-4 text-gold shrink-0" strokeWidth={2} />
            <span className="tabular-nums">{vehiclePlate || `${vehicleMake} ${vehicleModel}`}</span>
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-warning shrink-0">
            <Car className="h-4 w-4" strokeWidth={2} />
            No Car
          </span>
        )}
      </header>

      {/* Alerts (only shown when action is needed) */}
      {(activeReminders.length > 0 || missingReceiptLocal.length > 0) && (
        <div className="space-y-2">
          {missingReceiptLocal.length > 0 && (
            <Link
              href="/driver/history?tab=expenses"
              className="flex items-center gap-3 rounded-xl border border-danger/30 bg-danger/10 p-3.5 text-danger"
            >
              <ShieldAlert className="h-6 w-6 shrink-0" strokeWidth={2} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">
                  {missingReceiptLocal.length} expense needs receipt photo
                </p>
                <p className="text-xs opacity-90">Tap to check</p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0" />
            </Link>
          )}
          {activeReminders.map((rem) => {
            const isDanger = rem.severity === 'danger';
            return (
              <Link
                key={rem.id}
                href={rem.href === '/driver/expenses' ? '/driver/history?tab=expenses' : rem.href}
                className={`flex items-center gap-3 rounded-xl border p-3.5 ${
                  isDanger
                    ? 'border-danger/30 bg-danger/10 text-danger'
                    : 'border-warning/30 bg-warning/10 text-warning'
                }`}
              >
                {isDanger ? (
                  <ShieldAlert className="h-6 w-6 shrink-0" strokeWidth={2} />
                ) : (
                  <AlertTriangle className="h-6 w-6 shrink-0" strokeWidth={2} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{rem.title}</p>
                  <p className="text-xs opacity-90">{rem.detail}</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0" />
              </Link>
            );
          })}
        </div>
      )}

      {/* One-tap phone reminder opt-in (auto-hides once enabled) */}
      <PushReminderOptIn variant="home" />

      {/* 2 Big Primary Buttons */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/driver/add-ride"
          className="flex flex-col items-center justify-center gap-2 h-24 rounded-2xl bg-navy text-white shadow-sm hover:bg-navy-deep active:opacity-95"
        >
          <PlusCircle className="h-8 w-8 text-gold" strokeWidth={2} />
          <span className="text-base font-bold">Add Ride</span>
        </Link>
        <Link
          href="/driver/add-expense"
          className="flex flex-col items-center justify-center gap-2 h-24 rounded-2xl border-2 border-navy/20 bg-surface text-navy dark:text-white dark:border-slate-700 shadow-sm hover:border-navy/40"
        >
          <Receipt className="h-8 w-8 text-navy dark:text-gold" strokeWidth={2} />
          <span className="text-base font-bold">Add Expense</span>
        </Link>
      </div>

      {/* Cash With You */}
      <Card className="border-navy bg-navy text-white shadow-sm overflow-hidden">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <Link href="/driver/cash" className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
              <Wallet className="h-4 w-4 text-gold" strokeWidth={2} />
              Cash With You
            </div>
            <div className="text-3xl font-bold tabular-nums mt-1">{formatSar(cashInHand)}</div>
          </Link>
          <Link
            href="/driver/cash/handover"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-3 text-sm font-bold text-navy-deep shrink-0 hover:opacity-95"
          >
            <ArrowUpFromLine className="h-4 w-4" strokeWidth={2.25} />
            Give Cash
          </Link>
        </CardContent>
      </Card>

      {/* Today: 2 Simple Totals */}
      <div className="grid grid-cols-2 gap-3">
        <Link href="/driver/history?tab=rides" className="block">
          <Card className="border-line bg-surface hover:border-navy/30">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-ink-soft">Today&apos;s Rides</p>
              <p className="text-xl font-bold tabular-nums text-success mt-1">
                {formatSar(todayRevenue)}
              </p>
              <p className="text-xs text-ink-soft mt-0.5">
                {todayRides.length} {todayRides.length === 1 ? 'ride' : 'rides'}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/driver/history?tab=expenses" className="block">
          <Card className="border-line bg-surface hover:border-navy/30">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-ink-soft">Today&apos;s Expenses</p>
              <p className="text-xl font-bold tabular-nums text-danger mt-1">
                {formatSar(todayExpenseTotal)}
              </p>
              <p className="text-xs text-ink-soft mt-0.5">
                {todayExpenses.length} {todayExpenses.length === 1 ? 'item' : 'items'}
              </p>
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* Unpaid Vouchers (shown only when > 0) */}
      {voucherOutstanding > 0 && (
        <Link
          href="/driver/vouchers"
          className="flex items-center justify-between rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-warning"
        >
          <div className="flex items-center gap-2.5">
            <FileText className="h-5 w-5 shrink-0" strokeWidth={2} />
            <span className="text-sm font-bold">Unpaid Vouchers</span>
          </div>
          <div className="flex items-center gap-1.5 font-bold tabular-nums">
            <span>{formatSar(voucherOutstanding)}</span>
            <ChevronRight className="h-4 w-4" />
          </div>
        </Link>
      )}

      {/* Today's List */}
      <section className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-sm font-bold text-ink">Today&apos;s List</h2>
          <Link
            href="/driver/history"
            className="text-xs font-semibold text-navy dark:text-gold flex items-center gap-0.5"
          >
            See all <ChevronRight className="h-4 w-4" />
          </Link>
        </div>

        {todayFeed.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-ink-soft">
            No rides or expenses today yet.
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
            {todayFeed.map((item) => {
              const isRide = item.kind === 'ride';
              return (
                <Link
                  key={`${item.kind}-${item.id}`}
                  href={`/driver/history?tab=${isRide ? 'rides' : 'expenses'}`}
                  className="flex items-center justify-between px-4 py-3 hover:bg-canvas"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                        isRide ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
                      }`}
                    >
                      {isRide ? <Car className="h-5 w-5" /> : <Receipt className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">{item.title}</p>
                      <p className="text-xs text-ink-soft">
                        {item.status === 'synced'
                          ? 'Saved'
                          : item.status === 'failed'
                            ? 'Problem'
                            : 'Waiting'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-base font-bold tabular-nums shrink-0 ${
                      isRide ? 'text-success' : 'text-danger'
                    }`}
                  >
                    {isRide ? '+' : '−'}
                    {formatSar(item.amount)}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
