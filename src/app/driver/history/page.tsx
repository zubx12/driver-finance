'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Car,
  Receipt,
  Clock,
  CheckCircle2,
  Wallet,
  Building,
  Flag,
  PencilLine,
  AlertCircle,
  Plus,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import { db, type LocalExpense, type LocalRide, type SyncStatus } from '@/lib/db/dexie';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CorrectionRequestModal } from '@/components/driver/CorrectionRequestModal';
import { VoucherCollectModal } from '@/components/driver/VoucherCollectModal';
import { SkeletonCard, EmptyState } from '@/components/ui/skeleton-card';
import { createClient } from '@/lib/supabase/client';
import { retryEntry, discardEntry } from '@/lib/data/syncQueue';
import { runSync } from '@/lib/sync/sync-engine';
import { useMyExpenses, useMyRides } from '@/lib/db/use-my-entries';
import { formatSar } from '@/lib/format';
import { useDriver } from '@/contexts/DriverContext';
import { addDays, riyadhToday } from '@/lib/dates';
import { useToast } from '@/components/ui/ToastProvider';
import { friendlyDriverError } from '@/lib/driver/friendlyError';

const serverId = (id: string) => id.replace(/^srv-/, '');

type TypeFilter = 'all' | 'rides' | 'expenses';

type HistoryEntry =
  | { kind: 'ride'; date: string; createdAt: number; ride: LocalRide }
  | { kind: 'expense'; date: string; createdAt: number; expense: LocalExpense };

function formatDayHeading(date: string, todayStr: string): string {
  if (date === todayStr) return 'Today';
  if (date === addDays(todayStr, -1)) return 'Yesterday';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function SyncIssueActions({
  kind,
  id,
  syncStatus,
  lastError,
}: {
  kind: 'ride' | 'expense';
  id: string;
  syncStatus: SyncStatus;
  lastError?: string;
}) {
  if (syncStatus === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning" title={lastError}>
        <Clock className="h-3.5 w-3.5" />
        Waiting to upload
      </span>
    );
  }
  if (syncStatus !== 'failed') return null;

  return (
    <div className="mt-2 pt-2 border-t border-line flex items-center justify-between gap-2 text-xs text-danger">
      <span className="inline-flex items-center gap-1 font-semibold truncate">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        {lastError || 'Not saved'}
      </span>
      <span className="flex items-center gap-3 shrink-0 font-bold">
        <button
          type="button"
          className="underline cursor-pointer"
          onClick={async (e) => {
            e.stopPropagation();
            await retryEntry(kind, id);
            runSync(true);
          }}
        >
          Retry
        </button>
        <button
          type="button"
          className="underline cursor-pointer"
          onClick={async (e) => {
            e.stopPropagation();
            if (confirm('Delete this entry from your phone?')) {
              await discardEntry(kind, id);
            }
          }}
        >
          Delete
        </button>
      </span>
    </div>
  );
}

function DriverHistoryContent() {
  const toast = useToast();
  const { driverId } = useDriver();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialType: TypeFilter =
    tabParam === 'expenses' ? 'expenses' : tabParam === 'rides' ? 'rides' : 'all';

  const [typeFilter, setTypeFilter] = useState<TypeFilter>(initialType);
  const [customerFilter, setCustomerFilter] = useState<string>('ALL');
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [receivingTarget, setReceivingTarget] = useState<{
    ride: LocalRide;
    companyName?: string;
  } | null>(null);
  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<{
    type: 'ride' | 'expense';
    id: string;
    date: string;
    amount: number;
  } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');

  const allRides = useMyRides();
  const allExpenses = useMyExpenses();
  const payers = useLiveQuery(() => db.payers.toArray(), []);

  const todayStr = riyadhToday();

  const payerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of payers ?? []) {
      map.set(p.id, p.name);
    }
    return map;
  }, [payers]);

  const handleEditStart = (item: { id: string; amount: number }) => {
    setEditingId(item.id);
    setEditAmount(String(item.amount));
  };

  const handleEditSave = async (type: 'ride' | 'expense') => {
    if (!editingId) return;
    const id = editingId;
    const newAmount = parseFloat(editAmount);
    setEditingId(null);
    if (isNaN(newAmount) || newAmount <= 0) return;

    const rec = type === 'ride' ? await db.rides.get(id) : await db.expenses.get(id);
    if (!rec || rec.amount === newAmount) return;

    if (rec.syncStatus === 'synced') {
      const { data, error } = await createClient()
        .from(type === 'ride' ? 'rides' : 'expenses')
        .update({ amount: newAmount, updated_at: new Date().toISOString() })
        .eq('id', serverId(id))
        .select('id');
      if (error || !data?.length) {
        toast.error(
          'Could Not Update',
          friendlyDriverError(error, 'Old entries are locked. Tap the flag icon to ask the office.')
        );
        return;
      }
    }

    if (type === 'ride') await db.rides.update(id, { amount: newAmount });
    else await db.expenses.update(id, { amount: newAmount });
    toast.success('Amount Updated', formatSar(newAmount));
  };

  const monthStart = `${todayStr.slice(0, 7)}-01`;

  // Refresh synced entries from the server so office corrections appear cleanly on the driver's phone.
  useEffect(() => {
    if (!driverId || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    let active = true;
    const supabase = createClient();

    Promise.all([
      supabase
        .from('rides')
        .select('id, date, amount, payment_method, payment_status, route, notes, voucher_reference, original_amount, admin_edited_at, admin_edit_reason')
        .eq('driver_id', driverId)
        .gte('date', monthStart),
      supabase
        .from('expenses')
        .select('id, date, amount, category, description, original_amount, admin_edited_at, admin_edit_reason')
        .eq('driver_id', driverId)
        .gte('date', monthStart),
    ])
      .then(async ([ridesRes, expRes]) => {
        if (!active) return;
        for (const sr of ridesRes.data ?? []) {
          const local = (await db.rides.get(sr.id)) ?? (await db.rides.get(`srv-${sr.id}`));
          if (local && local.syncStatus === 'synced') {
            await db.rides.update(local.id, {
              date: sr.date,
              amount: Number(sr.amount),
              revenueType: sr.payment_method === 'Cash' ? 'CASH' : 'VOUCHER',
              paymentStatus: sr.payment_status as LocalRide['paymentStatus'],
              route: sr.route ?? undefined,
              notes: sr.notes ?? undefined,
              voucherReference: sr.voucher_reference ?? undefined,
              originalAmount: sr.original_amount != null ? Number(sr.original_amount) : undefined,
              adminEditedAt: sr.admin_edited_at ?? undefined,
              adminEditReason: sr.admin_edit_reason ?? undefined,
            });
          }
        }
        for (const se of expRes.data ?? []) {
          const local = (await db.expenses.get(se.id)) ?? (await db.expenses.get(`srv-${se.id}`));
          if (local && local.syncStatus === 'synced') {
            await db.expenses.update(local.id, {
              date: se.date,
              amount: Number(se.amount),
              category: se.category,
              description: se.description ?? undefined,
              originalAmount: se.original_amount != null ? Number(se.original_amount) : undefined,
              adminEditedAt: se.admin_edited_at ?? undefined,
              adminEditReason: se.admin_edit_reason ?? undefined,
            });
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [driverId, monthStart]);
  const runningMonthLabel = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const customerOptions = useMemo(() => {
    const names = new Set<string>();
    for (const r of allRides ?? []) {
      if (r.date < monthStart) continue;
      if (r.revenueType === 'VOUCHER') {
        const name = (r.payerName || (r.payerId ? payerNameById.get(r.payerId) : undefined) || '').trim();
        if (name) names.add(name);
      }
    }
    for (const p of payers ?? []) {
      const name = p.name.trim();
      if (name) names.add(name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [allRides, payers, payerNameById, monthStart]);

  const groupedDays = useMemo(() => {
    if (!allRides || !allExpenses) return [];

    const matchesCustomer = (ride: LocalRide) => {
      if (customerFilter === 'ALL') return true;
      if (customerFilter === 'CASH') return ride.revenueType === 'CASH';
      if (ride.revenueType !== 'VOUCHER') return false;
      const name = (ride.payerName || (ride.payerId ? payerNameById.get(ride.payerId) : undefined) || '').trim();
      return name.toLowerCase() === customerFilter.toLowerCase();
    };

    const entries: HistoryEntry[] = [];
    if (typeFilter !== 'expenses') {
      for (const ride of allRides) {
        if (ride.date >= monthStart && matchesCustomer(ride)) {
          entries.push({ kind: 'ride', date: ride.date, createdAt: ride.createdAt, ride });
        }
      }
    }
    if (typeFilter !== 'rides' && customerFilter === 'ALL') {
      for (const expense of allExpenses) {
        if (expense.date >= monthStart) {
          entries.push({
            kind: 'expense',
            date: expense.date,
            createdAt: expense.createdAt,
            expense,
          });
        }
      }
    }

    entries.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

    const byDate = new Map<string, { items: HistoryEntry[]; ridesSum: number; expSum: number }>();
    for (const item of entries) {
      let bucket = byDate.get(item.date);
      if (!bucket) {
        bucket = { items: [], ridesSum: 0, expSum: 0 };
        byDate.set(item.date, bucket);
      }
      bucket.items.push(item);
      if (item.kind === 'ride') bucket.ridesSum += Number(item.ride.amount);
      else bucket.expSum += Number(item.expense.amount);
    }

    return Array.from(byDate.entries()).map(([date, group]) => ({
      date,
      ...group,
    }));
  }, [allRides, allExpenses, typeFilter, customerFilter, monthStart, payerNameById]);

  const selectedExpense = allExpenses?.find((e) => e.id === selectedExpenseId);

  if (!allRides || !allExpenses) {
    return (
      <div className="p-4 space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    );
  }

  return (
    <>
      {correctionTarget && (
        <CorrectionRequestModal
          recordType={correctionTarget.type}
          recordId={correctionTarget.id}
          recordDate={correctionTarget.date}
          recordAmount={correctionTarget.amount}
          onClose={() => setCorrectionTarget(null)}
        />
      )}

      <VoucherCollectModal
        ride={receivingTarget?.ride ?? null}
        companyName={receivingTarget?.companyName}
        onClose={() => setReceivingTarget(null)}
      />

      {/* Expense Details Modal */}
      {selectedExpense && (
        <div className="fixed inset-0 z-50 flex flex-col bg-canvas dark:bg-zinc-950">
          <header className="flex items-center justify-between h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950">
            <h2 className="font-bold text-lg text-ink">Expense Details</h2>
            <button
              type="button"
              onClick={() => setSelectedExpenseId(null)}
              className="p-2 rounded-full hover:bg-canvas text-ink-soft cursor-pointer"
              aria-label="Close"
            >
              <X className="h-6 w-6" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-md mx-auto w-full pb-12">
            <Card className="border-line bg-surface">
              <CardContent className="p-4 divide-y divide-line text-sm">
                <div className="flex justify-between items-center pb-3">
                  <span className="text-ink-soft">Amount</span>
                  <span className="text-2xl font-bold tabular-nums text-danger">
                    {formatSar(selectedExpense.amount)}
                  </span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-ink-soft">Type</span>
                  <span className="font-semibold text-ink">{selectedExpense.category}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-ink-soft">Date</span>
                  <span className="font-semibold text-ink">{selectedExpense.date}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-ink-soft">Paid With</span>
                  <span className="font-semibold text-ink">
                    {selectedExpense.paymentSource === 'Own Money'
                      ? 'My Money'
                      : selectedExpense.paymentSource}
                  </span>
                </div>
                {selectedExpense.description && (
                  <div className="flex justify-between py-3 gap-4">
                    <span className="text-ink-soft">Note</span>
                    <span className="font-medium text-ink text-right">{selectedExpense.description}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-3">
                  <span className="text-ink-soft">Status</span>
                  {selectedExpense.syncStatus === 'synced' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-success text-xs">
                      <CheckCircle2 className="h-4 w-4" /> Saved
                    </span>
                  ) : selectedExpense.syncStatus === 'pending' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-warning text-xs">
                      <Clock className="h-4 w-4" /> Waiting to upload
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-danger text-xs">
                      <AlertCircle className="h-4 w-4" /> Not saved
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            {selectedExpense.receiptImageBase64 ? (
              <div className="rounded-2xl border border-line bg-surface p-3 space-y-2">
                <p className="text-xs font-semibold text-ink-soft">Receipt Photo</p>
                <img
                  src={selectedExpense.receiptImageBase64}
                  alt="Receipt"
                  className="w-full rounded-xl border border-line"
                />
              </div>
            ) : selectedExpense.syncStatus === 'synced' ? (
              <div className="rounded-xl border border-line bg-surface p-4 text-center text-sm text-ink-soft">
                Receipt saved on office server.
              </div>
            ) : null}
          </div>
        </div>
      )}

      <div className="p-4 space-y-4">
        <header className="pt-2 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">History</h1>
            <p className="text-xs font-medium text-ink-soft">{runningMonthLabel}</p>
          </div>
          <Link
            href={typeFilter === 'expenses' ? '/driver/add-expense' : '/driver/add-ride'}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-deep"
          >
            <Plus className="h-4 w-4 text-gold" strokeWidth={2.5} />
            {typeFilter === 'expenses' ? 'Add Expense' : 'Add Ride'}
          </Link>
        </header>

        {/* Type Filter + Easy Customer Button */}
        <div className="flex items-center gap-2">
          <div className="flex-1 grid grid-cols-3 gap-1 bg-surface border border-line p-1 rounded-xl">
            {(
              [
                ['all', 'All'],
                ['rides', 'Rides'],
                ['expenses', 'Expenses'],
              ] as [TypeFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTypeFilter(key);
                  if (key === 'expenses') setCustomerFilter('ALL');
                }}
                className={`py-2 text-xs font-bold rounded-lg cursor-pointer ${
                  typeFilter === key ? 'bg-navy text-white' : 'text-ink-soft hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {typeFilter !== 'expenses' && (
            <button
              type="button"
              onClick={() => setShowCustomerPicker(true)}
              className={`h-[42px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                customerFilter !== 'ALL'
                  ? 'border-navy bg-navy text-white'
                  : 'border-line bg-surface text-ink hover:border-navy/40'
              }`}
            >
              <SlidersHorizontal
                className={`h-4 w-4 ${customerFilter !== 'ALL' ? 'text-gold' : 'text-navy dark:text-gold'}`}
              />
              <span className="max-w-[6.5rem] truncate">
                {customerFilter === 'ALL'
                  ? 'Customer'
                  : customerFilter === 'CASH'
                  ? 'Cash'
                  : customerFilter}
              </span>
            </button>
          )}
        </div>

        {customerFilter !== 'ALL' && (
          <div className="flex items-center justify-between rounded-xl bg-navy/5 border border-navy/20 px-3 py-2 text-xs">
            <span className="font-semibold text-navy dark:text-gold">
              Showing: {customerFilter === 'CASH' ? 'Cash Rides' : customerFilter}
            </span>
            <button
              type="button"
              onClick={() => setCustomerFilter('ALL')}
              className="font-bold text-ink-soft hover:text-ink inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        )}

        {/* Simple Customer Picker Sheet */}
        {showCustomerPicker && (
          <div
            className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowCustomerPicker(false)}
          >
            <div
              className="w-full max-w-md bg-surface dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl border border-line p-4 pb-8 sm:pb-4 space-y-3 max-h-[75vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-line">
                <h2 className="text-base font-bold text-ink">Select Customer</h2>
                <button
                  type="button"
                  onClick={() => setShowCustomerPicker(false)}
                  className="p-1.5 rounded-lg text-ink-soft hover:text-ink cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setCustomerFilter('ALL');
                    setShowCustomerPicker(false);
                  }}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-bold cursor-pointer ${
                    customerFilter === 'ALL'
                      ? 'border-navy bg-navy text-white'
                      : 'border-line bg-canvas text-ink hover:border-navy/40'
                  }`}
                >
                  <span>All Customers &amp; Expenses</span>
                  {customerFilter === 'ALL' && <CheckCircle2 className="h-4 w-4 text-gold" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustomerFilter('CASH');
                    setShowCustomerPicker(false);
                  }}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-bold cursor-pointer ${
                    customerFilter === 'CASH'
                      ? 'border-navy bg-navy text-white'
                      : 'border-line bg-canvas text-ink hover:border-navy/40'
                  }`}
                >
                  <span>Cash Rides Only</span>
                  {customerFilter === 'CASH' && <CheckCircle2 className="h-4 w-4 text-gold" />}
                </button>

                {customerOptions.map((name) => {
                  const active = customerFilter.toLowerCase() === name.toLowerCase();
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        setCustomerFilter(name);
                        setShowCustomerPicker(false);
                      }}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-bold cursor-pointer ${
                        active
                          ? 'border-navy bg-navy text-white'
                          : 'border-line bg-canvas text-ink hover:border-navy/40'
                      }`}
                    >
                      <span className="truncate">{name}</span>
                      {active && <CheckCircle2 className="h-4 w-4 text-gold shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {groupedDays.length === 0 ? (
          <EmptyState
            icon={typeFilter === 'expenses' ? Receipt : Car}
            title={typeFilter === 'expenses' ? 'No expenses' : 'No entries'}
            description="Tap Add Ride on Home to log a trip."
          />
        ) : (
          <div className="space-y-4">
            {groupedDays.map((day) => (
              <div key={day.date} className="space-y-2">
                <div className="flex justify-between items-center px-1 py-1 border-b border-line">
                  <span className="text-xs font-bold text-ink-soft">
                    {formatDayHeading(day.date, todayStr)}
                  </span>
                  <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                    {day.ridesSum > 0 && (
                      <span className="text-success">+{formatSar(day.ridesSum)}</span>
                    )}
                    {day.expSum > 0 && (
                      <span className="text-danger">-{formatSar(day.expSum)}</span>
                    )}
                  </div>
                </div>

                {day.items.map((item) => {
                  if (item.kind === 'ride') {
                    const ride = item.ride;
                    const isUnpaidVoucher =
                      ride.revenueType === 'VOUCHER' && ride.paymentStatus === 'Outstanding';
                    const payer = ride.payerName || (ride.payerId ? payerNameById.get(ride.payerId) : undefined);
                    const detailParts = [
                      ride.route,
                      ride.revenueType === 'CASH' ? 'Cash' : payer || 'Voucher',
                      ride.time,
                    ].filter(Boolean);

                    return (
                      <Card key={`ride-${ride.id}`} className="border-line bg-surface">
                        <CardContent className="p-3.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                                  ride.revenueType === 'CASH'
                                    ? 'bg-success/10 text-success'
                                    : 'bg-warning/10 text-warning'
                                }`}
                              >
                                {ride.revenueType === 'CASH' ? (
                                  <Wallet className="h-5 w-5" />
                                ) : (
                                  <Building className="h-5 w-5" />
                                )}
                              </div>
                              <div className="min-w-0">
                                {editingId === ride.id ? (
                                  <input
                                    type="number"
                                    value={editAmount}
                                    onChange={(e) => setEditAmount(e.target.value)}
                                    onBlur={() => handleEditSave('ride')}
                                    onKeyDown={(e) => e.key === 'Enter' && handleEditSave('ride')}
                                    className="w-28 px-2 py-1 text-base font-bold border border-navy rounded-lg"
                                    autoFocus
                                  />
                                ) : (
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-base font-bold tabular-nums text-ink">
                                      {formatSar(ride.amount)}
                                    </p>
                                    {ride.date === todayStr && ride.syncStatus !== 'failed' && (
                                      <button
                                        type="button"
                                        onClick={() => handleEditStart(ride)}
                                        className="p-1 text-ink-soft hover:text-navy cursor-pointer"
                                        aria-label="Edit amount"
                                      >
                                        <PencilLine className="h-4 w-4" />
                                      </button>
                                    )}
                                  </div>
                                )}
                                <p className="text-xs text-ink-soft truncate">
                                  {detailParts.join(' · ')}
                                </p>
                                {ride.adminEditedAt && (
                                  <span
                                    className="mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                                    title={ride.adminEditReason ?? undefined}
                                  >
                                    Adjusted by Office
                                    {ride.originalAmount != null && Number(ride.originalAmount) !== Number(ride.amount)
                                      ? ` · Was ${formatSar(ride.originalAmount)}`
                                      : ''}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isUnpaidVoucher ? (
                                <div className="flex items-center gap-1.5">
                                  {ride.collectionMode === 'office' && (
                                    <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-navy/10 text-navy dark:text-gold">
                                      Office
                                    </span>
                                  )}
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2.5 text-xs font-bold text-navy dark:text-gold border-navy/30 hover:bg-navy/5"
                                    onClick={() =>
                                      setReceivingTarget({
                                        ride,
                                        companyName: payer || undefined,
                                      })
                                    }
                                  >
                                    Receive
                                  </Button>
                                </div>
                              ) : ride.syncStatus === 'synced' ? (
                                <span
                                  className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                                    ride.revenueType === 'CASH'
                                      ? 'bg-success/10 text-success'
                                      : 'bg-navy/10 text-navy dark:text-gold'
                                  }`}
                                >
                                  {ride.revenueType === 'CASH' ? 'Cash' : 'Paid'}
                                </span>
                              ) : null}

                              {ride.date !== todayStr && ride.syncStatus === 'synced' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCorrectionTarget({
                                      type: 'ride',
                                      id: serverId(ride.id),
                                      date: ride.date,
                                      amount: ride.amount,
                                    })
                                  }
                                  className="p-1.5 text-warning hover:bg-warning/10 rounded-lg cursor-pointer"
                                  title="Ask office to fix"
                                  aria-label="Ask office to fix"
                                >
                                  <Flag className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          <SyncIssueActions
                            kind="ride"
                            id={ride.id}
                            syncStatus={ride.syncStatus}
                            lastError={ride.lastError}
                          />
                        </CardContent>
                      </Card>
                    );
                  }

                  const exp = item.expense;
                  const payLabel = exp.paymentSource === 'Own Money' ? 'My Money' : exp.paymentSource;
                  const subParts = [exp.category, exp.description, exp.time].filter(Boolean);

                  return (
                    <Card
                      key={`exp-${exp.id}`}
                      className="border-line bg-surface cursor-pointer hover:border-navy/30"
                      onClick={() => setSelectedExpenseId(exp.id)}
                    >
                      <CardContent className="p-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-10 w-10 rounded-full bg-danger/10 text-danger flex items-center justify-center shrink-0">
                              <Receipt className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              {editingId === exp.id ? (
                                <input
                                  type="number"
                                  value={editAmount}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setEditAmount(e.target.value)}
                                  onBlur={() => handleEditSave('expense')}
                                  onKeyDown={(e) => e.key === 'Enter' && handleEditSave('expense')}
                                  className="w-28 px-2 py-1 text-base font-bold border border-navy rounded-lg"
                                  autoFocus
                                />
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <p className="text-base font-bold tabular-nums text-danger">
                                    -{formatSar(exp.amount)}
                                  </p>
                                  {exp.date === todayStr && exp.syncStatus !== 'failed' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleEditStart(exp);
                                      }}
                                      className="p-1 text-ink-soft hover:text-navy cursor-pointer"
                                      aria-label="Edit amount"
                                    >
                                      <PencilLine className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>
                              )}
                              <p className="text-xs text-ink-soft truncate">
                                {subParts.join(' · ')}
                              </p>
                              {exp.adminEditedAt && (
                                <span
                                  className="mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                                  title={exp.adminEditReason ?? undefined}
                                >
                                  Adjusted by Office
                                  {exp.originalAmount != null && Number(exp.originalAmount) !== Number(exp.amount)
                                    ? ` · Was ${formatSar(exp.originalAmount)}`
                                    : ''}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-semibold bg-canvas border border-line px-2.5 py-1 rounded-full text-ink-soft">
                              {payLabel}
                            </span>

                            {exp.date !== todayStr && exp.syncStatus === 'synced' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCorrectionTarget({
                                    type: 'expense',
                                    id: serverId(exp.id),
                                    date: exp.date,
                                    amount: exp.amount,
                                  });
                                }}
                                className="p-1.5 text-warning hover:bg-warning/10 rounded-lg cursor-pointer"
                                title="Ask office to fix"
                                aria-label="Ask office to fix"
                              >
                                <Flag className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <SyncIssueActions
                          kind="expense"
                          id={exp.id}
                          syncStatus={exp.syncStatus}
                          lastError={exp.lastError}
                        />
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export default function DriverHistoryPage() {
  return (
    <Suspense fallback={<div className="p-4 text-sm text-ink-soft">Loading…</div>}>
      <DriverHistoryContent />
    </Suspense>
  );
}
