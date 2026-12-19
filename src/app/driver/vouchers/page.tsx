'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Building, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';
import { db, type LocalRide } from '@/lib/db/dexie';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { VoucherCollectModal } from '@/components/driver/VoucherCollectModal';
import { useMyRides } from '@/lib/db/use-my-entries';
import { formatSar } from '@/lib/format';

export default function VouchersPage() {
  const allRides = useMyRides() ?? [];
  const payers = useLiveQuery(() => db.payers.toArray(), [], []);

  const [expandedPayerId, setExpandedPayerId] = useState<string | null>(null);
  const [receivingTarget, setReceivingTarget] = useState<{
    ride: LocalRide;
    companyName: string;
  } | null>(null);

  const voucherRides = allRides.filter((r) => r.revenueType === 'VOUCHER');
  const totalVoucherRevenue = voucherRides.reduce((sum, r) => sum + r.amount, 0);
  const collectedVoucherRevenue = voucherRides
    .filter((r) => r.paymentStatus === 'Collected')
    .reduce((sum, r) => sum + r.amount, 0);
  const outstandingVoucherRevenue = totalVoucherRevenue - collectedVoucherRevenue;

  const ridesByPayer = voucherRides.reduce((acc, ride) => {
    const name =
      ride.payerName ||
      (ride.payerId ? payers.find((p) => p.id === ride.payerId)?.name : undefined) ||
      'Company';
    const key = ride.payerId || `name:${name.toLowerCase()}`;
    if (!acc[key]) acc[key] = { name, rides: [] };
    acc[key].rides.push(ride);
    return acc;
  }, {} as Record<string, { name: string; rides: typeof voucherRides }>);

  return (
    <div className="flex flex-col min-h-screen bg-canvas dark:bg-zinc-950">
      <header className="flex items-center h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950 sticky top-0 z-10">
        <Link href="/driver" className="mr-3 p-1 text-ink-soft hover:text-ink">
          <ArrowLeft className="h-6 w-6" />
        </Link>
        <h1 className="font-bold text-lg text-ink">Unpaid Vouchers</h1>
      </header>

      <main className="flex-1 p-4 space-y-4">
        <Card className="border-navy bg-navy text-white shadow-sm">
          <CardContent className="p-5 text-center space-y-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gold">Unpaid Total</p>
              <div className="text-4xl font-bold tabular-nums mt-1">
                {formatSar(outstandingVoucherRevenue)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-3 border-t border-white/15">
              <div>
                <p className="text-white/70">All Vouchers</p>
                <p className="font-bold tabular-nums">{formatSar(totalVoucherRevenue)}</p>
              </div>
              <div>
                <p className="text-white/70">Paid</p>
                <p className="font-bold tabular-nums">{formatSar(collectedVoucherRevenue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-ink px-0.5">By Company</h2>

          {outstandingVoucherRevenue === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-soft">
              No unpaid vouchers.
            </div>
          ) : (
            <div className="space-y-2.5">
              {Object.entries(ridesByPayer).map(([payerKey, group]) => {
                const unpaid = group.rides.filter((r) => r.paymentStatus !== 'Collected');
                const unpaidTotal = unpaid.reduce((sum, r) => sum + r.amount, 0);
                if (unpaidTotal === 0) return null;

                const isExpanded = expandedPayerId === payerKey;
                const officeCount = unpaid.filter((r) => r.collectionMode === 'office').length;

                return (
                  <Card key={payerKey} className="border-line bg-surface overflow-hidden">
                    <button
                      type="button"
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-canvas cursor-pointer"
                      onClick={() => setExpandedPayerId((prev) => (prev === payerKey ? null : payerKey))}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-full bg-navy/10 flex items-center justify-center text-navy dark:text-gold shrink-0">
                          <Building className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-ink truncate">{group.name}</p>
                          <p className="text-xs text-ink-soft">
                            {unpaid.length} unpaid
                            {officeCount > 0 ? ` · ${officeCount} office collects` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold tabular-nums text-warning">
                          {formatSar(unpaidTotal)}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-5 w-5 text-ink-soft" />
                        ) : (
                          <ChevronDown className="h-5 w-5 text-ink-soft" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="bg-canvas border-t border-line divide-y divide-line">
                        {unpaid.map((ride) => (
                          <div
                            key={ride.id}
                            className="px-4 py-3 flex justify-between items-center gap-3 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-bold tabular-nums text-ink">{formatSar(ride.amount)}</p>
                                {ride.collectionMode === 'office' && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-navy/10 text-navy dark:text-gold">
                                    Office collects
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-ink-soft truncate mt-0.5">
                                {ride.date}
                                {ride.route ? ` · ${ride.route}` : ''}
                                {ride.voucherReference ? ` · #${ride.voucherReference}` : ''}
                              </p>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setReceivingTarget({ ride, companyName: group.name })
                              }
                              className="h-8 px-3 text-xs font-bold text-navy dark:text-gold border-navy/30 hover:bg-navy/5 shrink-0 gap-1"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Receive
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <VoucherCollectModal
        ride={receivingTarget?.ride ?? null}
        companyName={receivingTarget?.companyName}
        onClose={() => setReceivingTarget(null)}
      />
    </div>
  );
}
