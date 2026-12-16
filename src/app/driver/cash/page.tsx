'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpFromLine, ChevronDown, ChevronUp, Wallet } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useMyExpenses, useMyHandovers, useMyRides } from '@/lib/db/use-my-entries';
import { MySettlementCard } from '@/components/driver/MySettlementCard';
import { formatSar } from '@/lib/format';
import {
  calculateCashInHand,
  generateLedger,
  calculateCashRevenue,
  calculateCashExpenses,
  calculateTotalHandovers,
} from '@/lib/finance-service';

export default function DriverCashPage() {
  const allRides = useMyRides() ?? [];
  const allExpenses = useMyExpenses() ?? [];
  const allHandovers = useMyHandovers() ?? [];
  const [showAllActivity, setShowAllActivity] = useState(false);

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
            <span className="text-ink-soft">Cash from Rides</span>
            <span className="font-bold tabular-nums text-success">+ {formatSar(totalCashRides)}</span>
          </div>
          <div className="flex justify-between px-4 py-3">
            <span className="text-ink-soft">Paid with Ride Cash</span>
            <span className="font-bold tabular-nums text-danger">− {formatSar(totalCashExpenses)}</span>
          </div>
          <div className="flex justify-between px-4 py-3">
            <span className="text-ink-soft">Given to Office</span>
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
          <h2 className="text-sm font-bold text-ink px-0.5">Cash Given to Office</h2>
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
                submitted: { text: 'Waiting office', cls: 'text-navy bg-navy/10 dark:text-gold' },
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
