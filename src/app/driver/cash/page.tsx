'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpFromLine, CheckCircle2, ChevronDown, ChevronUp, AlertTriangle, Wallet } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useMyExpenses, useMyHandovers, useMyRides } from '@/lib/db/use-my-entries';
import { MySettlementCard } from '@/components/driver/MySettlementCard';
import { ackDriverPayout, type DriverPayout } from '@/lib/data/settlements';
import { useToast } from '@/components/ui/ToastProvider';
import { formatSar } from '@/lib/format';
import {
  calculateCashInHand,
  generateLedger,
  calculateCashRevenue,
  calculateCashExpenses,
  calculateTotalHandovers,
} from '@/lib/finance-service';

export default function DriverCashPage() {
  const toast = useToast();
  const allRides = useMyRides() ?? [];
  const allExpenses = useMyExpenses() ?? [];
  const allHandovers = useMyHandovers() ?? [];
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [payouts, setPayouts] = useState<DriverPayout[]>([]);
  const [ackBusyId, setAckBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    let active = true;
    fetch('/api/driver/payouts')
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { payouts?: DriverPayout[] } | null) => {
        if (active && body?.payouts) setPayouts(body.payouts);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const handleAckPayout = async (payoutId: string, status: 'acknowledged' | 'disputed') => {
    if (ackBusyId) return;
    let note: string | undefined;
    if (status === 'disputed') {
      const entered = window.prompt('What is wrong with this payout?');
      if (!entered || !entered.trim()) return;
      note = entered.trim();
    }
    setAckBusyId(payoutId);
    try {
      await ackDriverPayout({ payoutId, status, note });
      setPayouts((prev) =>
        prev.map((p) =>
          p.id === payoutId ? { ...p, driver_ack_status: status, driver_ack_note: note ?? null } : p
        )
      );
      toast.success(
        status === 'acknowledged' ? 'Receipt Confirmed' : 'Issue Sent to Office',
        status === 'acknowledged'
          ? 'Thank you for confirming this payout.'
          : 'The office will review your note.'
      );
    } catch (err) {
      toast.error('Could Not Update', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAckBusyId(null);
    }
  };

  const cashInHand = calculateCashInHand(allRides, allExpenses, allHandovers);
  const ledger = generateLedger(allRides, allExpenses, allHandovers).reverse();

  const totalCashRides = calculateCashRevenue(allRides);
  const totalCashExpenses = calculateCashExpenses(allExpenses);
  const totalHandovers = calculateTotalHandovers(allHandovers);

  return (
    <div className="p-4 space-y-5">
      <header className="pt-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink">My Cash</h1>
      </header>

      {/* Big Cash With You Card */}
      <Card className="border-navy bg-navy text-white shadow-sm overflow-hidden">
        <CardContent className="p-5 text-center space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gold flex items-center justify-center gap-1.5">
              <Wallet className="h-4 w-4" />
              Cash With You
            </p>
            <div className="text-4xl font-bold tabular-nums mt-1">{formatSar(cashInHand)}</div>
          </div>

          <Link
            href="/driver/cash/handover"
            className="flex items-center justify-center gap-2 w-full h-12 rounded-xl bg-gold text-navy-deep font-bold text-sm hover:opacity-95"
          >
            <ArrowUpFromLine className="h-5 w-5" strokeWidth={2.25} />
            Give Cash to Office
          </Link>
        </CardContent>
      </Card>

      {/* Simple 3-Line Breakdown */}
      <Card className="border-line bg-surface">
        <CardContent className="p-0 divide-y divide-line text-sm">
          <div className="flex justify-between px-4 py-3">
            <span className="text-ink-soft">Cash you collected</span>
            <span className="font-bold tabular-nums text-success">+ {formatSar(totalCashRides)}</span>
          </div>
          <div className="flex justify-between px-4 py-3">
            <span className="text-ink-soft">Paid by you (ride cash)</span>
            <span className="font-bold tabular-nums text-danger">− {formatSar(totalCashExpenses)}</span>
          </div>
          <div className="flex justify-between px-4 py-3">
            <span className="text-ink-soft">Cash you gave office</span>
            <span className="font-bold tabular-nums text-warning">− {formatSar(totalHandovers)}</span>
          </div>
          <div className="flex justify-between px-4 py-3 bg-canvas">
            <span className="font-bold text-ink">Cash With You</span>
            <span className="font-bold tabular-nums text-navy dark:text-gold">{formatSar(cashInHand)}</span>
          </div>
        </CardContent>
      </Card>

      {/* Cash Handovers Sent */}
      {allHandovers.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-ink px-0.5">Cash You Gave Office</h2>
          <div className="space-y-2">
            {allHandovers.slice(0, 8).map((h) => {
              const state =
                h.syncStatus === 'failed'
                  ? 'rejected'
                  : h.syncStatus !== 'synced'
                    ? 'uploading'
                    : h.reviewStatus ?? 'submitted';
              const badge = {
                uploading: { text: 'Waiting', cls: 'text-warning bg-warning/10' },
                rejected: { text: 'Problem', cls: 'text-danger bg-danger/10' },
                submitted: { text: 'Waiting for office', cls: 'text-navy bg-navy/10 dark:text-gold' },
                confirmed: { text: 'Confirmed', cls: 'text-success bg-success/10' },
                disputed: { text: 'Disputed', cls: 'text-danger bg-danger/10' },
              }[state];

              return (
                <Card key={h.id} className="border-line bg-surface">
                  <CardContent className="p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-base tabular-nums text-ink">{formatSar(h.amount)}</div>
                      <div className="text-xs text-ink-soft">
                        {h.date}
                        {h.handedTo ? ` · ${h.handedTo}` : ''}
                      </div>
                      {(h.adminNote || h.lastError) && (
                        <div className="text-xs text-ink-soft mt-1">
                          {state === 'rejected' ? h.lastError : h.adminNote}
                        </div>
                      )}
                    </div>
                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${badge.cls}`}>
                      {badge.text}
                    </span>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Payouts Received from Office */}
      {payouts.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-ink px-0.5">Money Office Paid You</h2>
          <div className="space-y-2">
            {payouts.slice(0, 8).map((p) => (
              <Card key={p.id} className="border-line bg-surface">
                <CardContent className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-base tabular-nums text-success">
                        + {formatSar(p.amount)}
                      </div>
                      <div className="text-xs text-ink-soft">
                        {p.date} · {p.payout_type.replace('_', ' ')} ·{' '}
                        {p.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}
                        {p.reference ? ` · #${p.reference}` : ''}
                      </div>
                      {p.notes && <div className="text-xs text-ink-soft mt-0.5">{p.notes}</div>}
                    </div>
                    {p.driver_ack_status === 'acknowledged' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-success/10 text-success shrink-0">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmed
                      </span>
                    ) : p.driver_ack_status === 'disputed' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-danger/10 text-danger shrink-0">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Reported
                      </span>
                    ) : null}
                  </div>

                  {p.driver_ack_status === 'recorded' && (
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        disabled={ackBusyId === p.id}
                        onClick={() => void handleAckPayout(p.id, 'acknowledged')}
                        className="flex-1 h-9 rounded-xl bg-success hover:opacity-90 text-white text-xs font-bold"
                      >
                        {ackBusyId === p.id ? 'Saving…' : 'Got It · Received'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={ackBusyId === p.id}
                        onClick={() => void handleAckPayout(p.id, 'disputed')}
                        className="h-9 rounded-xl text-xs font-bold text-danger border-danger/30"
                      >
                        Wrong Amount
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Monthly Settlement */}
      <MySettlementCard />

      {/* Collapsible Cash Activity */}
      {ledger.length > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            onClick={() => setShowAllActivity((v) => !v)}
            className="flex items-center justify-between w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm font-bold text-ink cursor-pointer"
          >
            <span>Cash Activity ({ledger.length})</span>
            {showAllActivity ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
          </button>

          {showAllActivity && (
            <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
              {ledger.map((entry) => (
                <div key={entry.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold text-ink">{entry.description}</p>
                    <p className="text-xs text-ink-soft">{entry.date}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold tabular-nums ${entry.isPositive ? 'text-success' : 'text-danger'}`}>
                      {entry.isPositive ? '+' : '−'} {formatSar(entry.amount)}
                    </p>
                    <p className="text-[11px] text-ink-soft tabular-nums">
                      Bal: {formatSar(entry.runningBalance)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
