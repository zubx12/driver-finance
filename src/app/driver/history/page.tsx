'use client';

import { Suspense, useState } from 'react';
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
  Circle,
  Flag,
  PencilLine,
  AlertCircle,
  Plus,
  X,
} from 'lucide-react';
import { db, type SyncStatus } from '@/lib/db/dexie';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CorrectionRequestModal } from '@/components/driver/CorrectionRequestModal';
import { SkeletonCard, EmptyState } from '@/components/ui/skeleton-card';
import { createClient } from '@/lib/supabase/client';
import { retryEntry, discardEntry } from '@/lib/data/syncQueue';
import { runSync } from '@/lib/sync/sync-engine';
import { useMyExpenses, useMyRides } from '@/lib/db/use-my-entries';
import { formatSar } from '@/lib/format';
import { riyadhToday } from '@/lib/dates';
import { useToast } from '@/components/ui/ToastProvider';

const serverId = (id: string) => id.replace(/^srv-/, '');

function SyncBadge({
  kind,
  entry,
}: {
  kind: 'ride' | 'expense';
  entry: { id: string; syncStatus: SyncStatus; lastError?: string };
}) {
  if (entry.syncStatus === 'synced') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-success">
        <CheckCircle2 className="h-3.5 w-3.5" /> Saved
      </span>
    );
  }
  if (entry.syncStatus === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-warning" title={entry.lastError}>
        <Clock className="h-3.5 w-3.5" /> Waiting
      </span>
    );
  }
  return (
    <span className="flex flex-col items-end gap-1 text-danger">
      <span className="inline-flex items-center gap-1 font-semibold">
        <AlertCircle className="h-3.5 w-3.5" /> Problem
      </span>
      {entry.lastError && <span className="max-w-[14rem] text-right text-[11px]">{entry.lastError}</span>}
      <span className="flex gap-3 text-xs font-semibold">
        <button
          className="underline cursor-pointer"
          onClick={async (e) => {
            e.stopPropagation();
            await retryEntry(kind, entry.id);
            runSync(true);
          }}
        >
          Retry
        </button>
        <button
          className="underline cursor-pointer"
          onClick={async (e) => {
            e.stopPropagation();
            if (confirm('Delete this entry from your phone?')) {
              await discardEntry(kind, entry.id);
            }
          }}
        >
          Delete
        </button>
      </span>
    </span>
  );
}

function groupByDate<T extends { date: string }>(items: T[]): Record<string, T[]> {
  return items.reduce((acc, item) => {
    if (!acc[item.date]) acc[item.date] = [];
    acc[item.date].push(item);
    return acc;
  }, {} as Record<string, T[]>);
}

type DateFilter = 'All' | 'Today' | 'Week' | 'Month';

function DriverHistoryContent() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'expenses' ? 'expenses' : 'rides';

  const [activeTab, setActiveTab] = useState<'rides' | 'expenses'>(initialTab);
  const [rideFilter, setRideFilter] = useState<'ALL' | 'CASH' | 'VOUCHER'>('ALL');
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

  const filterByDate = (date: string) => {
    if (dateFilter === 'All') return true;
    if (dateFilter === 'Today') return date === todayStr;
    const itemDateObj = new Date(`${date}T12:00:00Z`);
    const todayObj = new Date(`${todayStr}T12:00:00Z`);
    if (dateFilter === 'Week') {
      const weekAgo = new Date(todayObj.getTime() - 7 * 86400000);
      return itemDateObj >= weekAgo;
    }
    const monthStart = `${todayStr.slice(0, 7)}-01`;
    return date >= monthStart;
  };

  const filteredRides = allRides
    ?.filter((r) => rideFilter === 'ALL' || r.revenueType === rideFilter)
    ?.filter((r) => filterByDate(r.date));

  const filteredExpenses = allExpenses?.filter((e) => filterByDate(e.date));
  const selectedExpense = allExpenses?.find((e) => e.id === selectedExpenseId);

  const getPayerName = (id?: string) => {
    if (!id || !payers) return null;
    return payers.find((p) => p.id === id)?.name;
  };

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

      {/* Expense Receipt Modal */}
      {selectedExpense && (
        <div className="fixed inset-0 z-50 flex flex-col bg-canvas dark:bg-zinc-950">
          <header className="flex items-center justify-between h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950">
            <h2 className="font-bold text-lg text-ink">Expense Receipt</h2>
            <button
              onClick={() => setSelectedExpenseId(null)}
              className="p-2 rounded-full hover:bg-canvas text-ink-soft cursor-pointer"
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
                  <span className="text-ink-soft">For</span>
                  <span className="font-semibold text-ink">{selectedExpense.category}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-ink-soft">Date</span>
                  <span className="font-semibold text-ink">{selectedExpense.date}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-ink-soft">Paid With</span>
                  <span className="font-semibold text-ink">
                    {selectedExpense.paymentSource === 'Own Money' ? 'My Money' : selectedExpense.paymentSource}
                  </span>
                </div>
                {selectedExpense.description && (
                  <div className="flex justify-between py-3 gap-4">
                    <span className="text-ink-soft">Note</span>
                    <span className="font-medium text-ink text-right">{selectedExpense.description}</span>
                  </div>
                )}
                <div className="flex justify-between pt-3">
                  <span className="text-ink-soft">Status</span>
                  <SyncBadge kind="expense" entry={selectedExpense} />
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
            ) : (
              <div className="rounded-xl border border-line bg-surface p-4 text-center text-sm text-ink-soft">
                No receipt photo
              </div>
            )}
          </div>
        </div>
      )}

      <div className="p-4 space-y-4">
        <header className="pt-2 flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight text-ink">History</h1>
          <Link
            href={activeTab === 'expenses' ? '/driver/add-expense' : '/driver/add-ride'}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-deep"
          >
            <Plus className="h-4 w-4 text-gold" strokeWidth={2.5} />
            {activeTab === 'expenses' ? 'Add Expense' : 'Add Ride'}
          </Link>
        </header>

        {/* Simple Date Filter Pills */}
        <div className="grid grid-cols-4 gap-1.5 bg-surface border border-line p-1 rounded-xl">
          {(['Today', 'Week', 'Month', 'All'] as const).map((df) => (
            <button
              key={df}
              type="button"
              onClick={() => setDateFilter(df)}
              className={`py-2 text-xs font-bold rounded-lg cursor-pointer ${
                dateFilter === df ? 'bg-navy text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {df}
            </button>
          ))}
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v === 'expenses' ? 'expenses' : 'rides')}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2 h-11">
            <TabsTrigger value="rides" className="font-bold">
              Rides
            </TabsTrigger>
            <TabsTrigger value="expenses" className="font-bold">
              Expenses
            </TabsTrigger>
          </TabsList>

          {/* RIDES TAB */}
          <TabsContent value="rides" className="space-y-4 mt-3">
            <div className="grid grid-cols-3 gap-1.5 bg-surface border border-line p-1 rounded-xl">
              {(['ALL', 'CASH', 'VOUCHER'] as const).map((rf) => (
                <button
                  key={rf}
                  type="button"
                  onClick={() => setRideFilter(rf)}
                  className={`py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                    rideFilter === rf ? 'bg-navy text-white' : 'text-ink-soft'
                  }`}
                >
                  {rf === 'ALL' ? 'All' : rf === 'CASH' ? 'Cash' : 'Voucher'}
                </button>
              ))}
            </div>

            {filteredRides?.length === 0 ? (
              <EmptyState icon={Car} title="No rides" description="Tap Add Ride on Home to log one." />
            ) : (
              Object.entries(groupByDate(filteredRides ?? [])).map(([date, rides]) => (
                <div key={date} className="space-y-2">
                  <div className="flex justify-between items-center px-1 py-1.5 border-b border-line">
                    <span className="text-xs font-bold text-ink-soft">
                      {date === todayStr
                        ? 'Today'
                        : new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            timeZone: 'UTC',
                          })}
                    </span>
                    <span className="text-xs font-bold tabular-nums text-success">
                      {formatSar(rides.reduce((s, r) => s + r.amount, 0))}
                    </span>
                  </div>

                  {rides.map((ride) => (
                    <Card key={ride.id} className="border-line bg-surface">
                      <CardContent className="p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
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
                                <div className="flex items-center gap-2">
                                  <p className="text-base font-bold tabular-nums text-ink">
                                    {formatSar(ride.amount)}
                                  </p>
                                  {ride.date === todayStr && ride.syncStatus !== 'failed' && (
                                    <button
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
                                {ride.route ? `${ride.route} · ` : ''}
                                {ride.revenueType === 'CASH'
                                  ? 'Cash'
                                  : ride.payerName || getPayerName(ride.payerId) || 'Voucher'}
                                {ride.time ? ` · ${ride.time}` : ''}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${
                              ride.revenueType === 'CASH'
                                ? 'bg-success/10 text-success'
                                : 'bg-warning/10 text-warning'
                            }`}
                          >
                            {ride.revenueType === 'CASH' ? 'Cash' : 'Voucher'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs pt-2 border-t border-line">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {ride.paymentStatus === 'Received' || ride.paymentStatus === 'Collected' ? (
                              <>
                                <CheckCircle2 className="h-4 w-4 text-success" />
                                <span className="text-success">Paid</span>
                              </>
                            ) : (
                              <>
                                <Circle className="h-4 w-4 text-warning" />
                                <span className="text-warning">Unpaid</span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            {ride.revenueType === 'VOUCHER' && ride.paymentStatus === 'Outstanding' && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs font-bold text-success border-success/30 hover:bg-success/10"
                                disabled={collectingId === ride.id}
                                onClick={() => markVoucherCollected(ride.id)}
                              >
                                {collectingId === ride.id ? '…' : 'Mark Paid'}
                              </Button>
                            )}
                            {ride.date !== todayStr && ride.syncStatus === 'synced' && (
                              <button
                                onClick={() =>
                                  setCorrectionTarget({
                                    type: 'ride',
                                    id: serverId(ride.id),
                                    date: ride.date,
                                    amount: ride.amount,
                                  })
                                }
                                className="flex items-center gap-1 text-warning font-semibold cursor-pointer"
                              >
                                <Flag className="h-3.5 w-3.5" /> Ask Fix
                              </button>
                            )}
                            <SyncBadge kind="ride" entry={ride} />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ))
            )}
          </TabsContent>

          {/* EXPENSES TAB */}
          <TabsContent value="expenses" className="space-y-4 mt-3">
            {filteredExpenses?.length === 0 ? (
              <EmptyState icon={Receipt} title="No expenses" description="Tap Add Expense on Home to log one." />
            ) : (
              Object.entries(groupByDate(filteredExpenses ?? [])).map(([date, exps]) => (
                <div key={date} className="space-y-2">
                  <div className="flex justify-between items-center px-1 py-1.5 border-b border-line">
                    <span className="text-xs font-bold text-ink-soft">
                      {date === todayStr
                        ? 'Today'
                        : new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            timeZone: 'UTC',
                          })}
                    </span>
                    <span className="text-xs font-bold tabular-nums text-danger">
                      {formatSar(exps.reduce((s, r) => s + r.amount, 0))}
                    </span>
                  </div>

                  {exps.map((exp) => (
                    <Card
                      key={exp.id}
                      className="border-line bg-surface cursor-pointer hover:border-navy/30"
                      onClick={() => setSelectedExpenseId(exp.id)}
                    >
                      <CardContent className="p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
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
                                <div className="flex items-center gap-2">
                                  <p className="text-base font-bold tabular-nums text-ink">
                                    {formatSar(exp.amount)}
                                  </p>
                                  {exp.date === todayStr && exp.syncStatus !== 'failed' && (
                                    <button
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
                              <p className="text-xs text-ink-soft truncate">{exp.category}</p>
                            </div>
                          </div>

                          <span className="text-xs font-semibold bg-canvas border border-line px-2.5 py-1 rounded-full shrink-0 text-ink-soft">
                            {exp.paymentSource === 'Own Money' ? 'My Money' : exp.paymentSource}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs pt-2 border-t border-line">
                          <span className="font-semibold text-navy dark:text-gold">
                            {exp.receiptImageBase64 ? 'View Receipt' : 'No Receipt'}
                          </span>
                          <div className="flex items-center gap-3">
                            {exp.date !== todayStr && exp.syncStatus === 'synced' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCorrectionTarget({
                                    type: 'expense',
                                    id: serverId(exp.id),
                                    date: exp.date,
                                    amount: exp.amount,
                                  });
                                }}
                                className="flex items-center gap-1 text-warning font-semibold cursor-pointer"
                              >
                                <Flag className="h-3.5 w-3.5" /> Ask Fix
                              </button>
                            )}
                            <SyncBadge kind="expense" entry={exp} />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ))
            )}
          </TabsContent>
        </Tabs>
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
