'use client';

import { Suspense, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { db, type LocalExpense, type LocalRide, type SyncStatus } from '@/lib/db/dexie';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CorrectionRequestModal } from '@/components/driver/CorrectionRequestModal';
import { SkeletonCard, EmptyState } from '@/components/ui/skeleton-card';
import { createClient } from '@/lib/supabase/client';
import { retryEntry, discardEntry } from '@/lib/data/syncQueue';
import { runSync } from '@/lib/sync/sync-engine';
import { useMyExpenses, useMyRides } from '@/lib/db/use-my-entries';
import { formatSar } from '@/lib/format';
import { addDays, riyadhToday } from '@/lib/dates';
import { useToast } from '@/components/ui/ToastProvider';

const serverId = (id: string) => id.replace(/^srv-/, '');

type TypeFilter = 'all' | 'rides' | 'expenses';
type DateFilter = 'All' | 'Today' | 'Week' | 'Month';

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
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialType: TypeFilter =
    tabParam === 'expenses' ? 'expenses' : tabParam === 'rides' ? 'rides' : 'all';

  const [typeFilter, setTypeFilter] = useState<TypeFilter>(initialType);
  const [dateFilter, setDateFilter] = useState<DateFilter>('All');
  const [collectingId, setCollectingId] = useState<string | null>(null);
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
        toast.error(error?.message ?? 'Cannot edit old entries. Tap Ask Fix instead.');
        return;
      }
    }

    if (type === 'ride') await db.rides.update(id, { amount: newAmount });
    else await db.expenses.update(id, { amount: newAmount });
    toast.success('Updated');
  };

  const markVoucherCollected = async (rideId: string) => {
    setCollectingId(rideId);
    try {
      const ride = await db.rides.get(rideId);
      if (ride?.syncStatus === 'synced') {
        const { error } = await createClient().rpc('collect_voucher', { p_ride_id: serverId(rideId) });
        if (error) throw new Error(error.message);
      }
      await db.rides.update(rideId, { paymentStatus: 'Collected' });
      toast.success('Marked as paid');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not mark as paid');
    }
    setCollectingId(null);
  };

  const groupedDays = useMemo(() => {
    if (!allRides || !allExpenses) return [];
    const weekCutoff = addDays(todayStr, -7);
    const monthStart = `${todayStr.slice(0, 7)}-01`;

    const matchesDate = (d: string) => {
      if (dateFilter === 'All') return true;
      if (dateFilter === 'Today') return d === todayStr;
      if (dateFilter === 'Week') return d >= weekCutoff;
      return d >= monthStart;
    };

    const entries: HistoryEntry[] = [];
    if (typeFilter !== 'expenses') {
      for (const ride of allRides) {
        if (matchesDate(ride.date)) {
          entries.push({ kind: 'ride', date: ride.date, createdAt: ride.createdAt, ride });
        }
      }
    }
    if (typeFilter !== 'rides') {
      for (const expense of allExpenses) {
        if (matchesDate(expense.date)) {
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
  }, [allRides, allExpenses, typeFilter, dateFilter, todayStr]);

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
          <h1 className="text-2xl font-bold tracking-tight text-ink">History</h1>
          <Link
            href={typeFilter === 'expenses' ? '/driver/add-expense' : '/driver/add-ride'}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-deep"
          >
            <Plus className="h-4 w-4 text-gold" strokeWidth={2.5} />
            {typeFilter === 'expenses' ? 'Add Expense' : 'Add Ride'}
          </Link>
        </header>

        {/* Simple Type Filter */}
        <div className="grid grid-cols-3 gap-1.5 bg-surface border border-line p-1 rounded-xl">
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
              onClick={() => setTypeFilter(key)}
              className={`py-2 text-xs font-bold rounded-lg cursor-pointer ${
                typeFilter === key ? 'bg-navy text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Simple Date Filter */}
        <div className="flex gap-2">
          {(['All', 'Today', 'Week', 'Month'] as const).map((df) => (
            <button
              key={df}
              type="button"
              onClick={() => setDateFilter(df)}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                dateFilter === df
                  ? 'border-navy bg-navy/10 text-navy dark:border-gold dark:bg-gold/10 dark:text-gold'
                  : 'border-line bg-surface text-ink-soft hover:text-ink'
              }`}
            >
              {df}
            </button>
          ))}
        </div>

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
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isUnpaidVoucher ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 px-2.5 text-xs font-bold text-success border-success/40 hover:bg-success/10"
                                  disabled={collectingId === ride.id}
                                  onClick={() => markVoucherCollected(ride.id)}
                                >
                                  {collectingId === ride.id ? '…' : 'Mark Paid'}
                                </Button>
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
