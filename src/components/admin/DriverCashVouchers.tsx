'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Lock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchDriverStatement, type DriverStatement } from '@/lib/data/reports';
import { quickSettleDriverMonth } from '@/lib/data/settlements';
import { SettlementBreakdown, balanceWords, signed } from '@/components/SettlementBreakdown';
import { riyadhToday } from '@/lib/dates';
import { formatAmount, formatSar } from '@/lib/format';
import { voidDriverPayout } from '@/lib/data/settlements';
import { useToast } from '@/components/ui/ToastProvider';

// Driver workspace, "Cash & Settlements" tab: the selected month's cash
// balance with the office, direct month settlement, and submitted cash handovers.

const money = formatAmount;
const HANDOVER_STATUS: Record<string, string> = {
  submitted: 'Waiting for the office',
  confirmed: 'Confirmed',
  disputed: 'Disputed',
};

export function DriverCashVouchers({
  driverId,
  month,
  refreshKey = 0,
  liveEstimatedPay = 0,
  monthSelector,
  onSettled,
}: {
  driverId: string;
  month: string;
  refreshKey?: number;
  liveEstimatedPay?: number;
  monthSelector?: React.ReactNode;
  onSettled?: () => void;
}) {
  const toast = useToast();
  const [st, setSt] = useState<DriverStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [settledAmount, setSettledAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [writeOff, setWriteOff] = useState('');
  const [writeOffReason, setWriteOffReason] = useState('');
  const [settling, setSettling] = useState(false);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settleNotice, setSettleNotice] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchDriverStatement(driverId, month)
      .then((s) => {
        if (current) {
          setSt(s);
          setSettleOpen(false);
          setSettleError(null);
        }
      })
      .catch((e) => {
        if (current) setError((e as Error).message);
      });
    return () => {
      current = false;
    };
  }, [driverId, month, refreshKey]);

  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;

  const handed = st?.handovers ?? [];
  const payouts = st?.payouts ?? [];
  const byStatus = (s: string) =>
    handed.filter((h) => h.status === s).reduce((t, h) => t + Number(h.amount), 0);

  const handleVoidPayout = async (payoutId: string) => {
    const reason = window.prompt('Reason for voiding this payout?');
    if (!reason || !reason.trim()) return;
    try {
      await voidDriverPayout(payoutId, reason.trim());
      toast.success('Payout voided');
      onSettled?.();
      setSt((prev) =>
        prev
          ? {
              ...prev,
              payouts: (prev.payouts ?? []).filter((p) => p.id !== payoutId),
            }
          : prev
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not void payout');
    }
  };

  const today = riyadhToday();
  const settlement = st?.settlement;
  const isMonthEnded = settlement ? settlement.period_end <= today : false;
  const earlierOpenBlocker = settlement?.blockers.find((b) =>
    b.includes('must be settled first')
  );
  const hasUnfinalizedPay = settlement?.blockers.some((b) =>
    b.includes('not finalized')
  );

  const openSettleForm = () => {
    if (!settlement) return;
    setSettledAmount(
      String(Math.round(Math.abs(settlement.closing_balance) * 100) / 100)
    );
    setMethod('cash');
    setReference('');
    setNote('');
    setWriteOff('');
    setWriteOffReason('');
    setSettleError(null);
    setSettleNotice(null);
    setSettleOpen(true);
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlement) return;
    const paidNum = Number(settledAmount || 0);
    const writeOffNum =
      settlement.driver_status === 'Leaving' ? Number(writeOff || 0) : 0;
    if (!Number.isFinite(paidNum) || paidNum < 0 || !Number.isFinite(writeOffNum) || writeOffNum < 0) {
      setSettleError('Enter valid non-negative amounts.');
      return;
    }
    if (writeOffNum > 0 && !writeOffReason.trim()) {
      setSettleError('Give the reason for the write-off.');
      return;
    }

    setSettling(true);
    setSettleError(null);
    try {
      const updated = await quickSettleDriverMonth({
        driverId,
        month,
        settledAmount: paidNum,
        method: paidNum > 0 ? method : null,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
        writeOff: writeOffNum,
        writeOffReason: writeOffReason.trim() || undefined,
      });
      setSt((prev) => (prev ? { ...prev, settlement: updated } : prev));
      setSettleOpen(false);
      setSettleNotice('Month settled and balance updated.');
      toast.success('Month settled and balance carried forward');
      onSettled?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Settlement failed.';
      setSettleError(msg);
      toast.error(msg);
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="border-line bg-surface">
        <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="text-sm font-semibold">Month Breakdown</CardTitle>
            {settlement?.status === 'closed' && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                <Lock className="h-3.5 w-3.5" />
                Settled
              </span>
            )}
          </div>
          {monthSelector}
        </CardHeader>
        <CardContent className="space-y-3">
          {!settlement ? (
            <div className="h-32 bg-zinc-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
          ) : (
            <>
              <SettlementBreakdown s={settlement} liveEstimatedPay={liveEstimatedPay} />
              {(() => {
                const effectiveClosing =
                  settlement.status === 'closed'
                    ? (settlement.carried_forward ?? 0)
                    : settlement.status === 'open' &&
                        Number(settlement.driver_pay) === 0 &&
                        liveEstimatedPay > 0
                      ? Math.round((Number(settlement.closing_balance) - liveEstimatedPay) * 100) / 100
                      : settlement.closing_balance;

                if (settlement.status === 'open' && earlierOpenBlocker) {
                  return (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/20 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                      <p className="font-semibold">
                        This month only: {signed(effectiveClosing)}
                      </p>
                      <p className="text-[11px] opacity-90">
                        {earlierOpenBlocker} — earlier month balance has not carried into this month yet. Check Live Balance above for the true total owed.
                      </p>
                    </div>
                  );
                }

                return (
                  <p className="text-sm font-semibold text-ink">
                    {balanceWords(effectiveClosing, 'office')}
                    {settlement.status === 'closed' ? ' (settled)' : ''}
                  </p>
                );
              })()}

              {settleNotice && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {settleNotice}
                </p>
              )}

              {settlement.status === 'open' && (
                <div className="pt-1 border-t border-line/70 space-y-2.5">
                  {!isMonthEnded ? (
                    <p className="text-xs text-ink-soft">
                      Month still in progress — record cash handovers anytime above.
                    </p>
                  ) : settlement.handovers_submitted_count > 0 ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Confirm waiting handover(s) in{' '}
                      <Link href="/admin/inbox?tab=handovers" className="font-semibold underline">
                        Inbox
                      </Link>{' '}
                      before settling this month.
                    </p>
                  ) : earlierOpenBlocker ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {earlierOpenBlocker} (switch Statement Month above to settle it).
                    </p>
                  ) : !settleOpen ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={openSettleForm}
                      className="h-8 rounded-lg text-xs font-semibold"
                    >
                      Settle &amp; Close Month
                    </Button>
                  ) : (
                    <form
                      onSubmit={handleSettle}
                      className="rounded-xl border border-line bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-3"
                    >
                      {hasUnfinalizedPay && (
                        <p className="text-xs text-ink-soft">
                          Monthly vehicle payout will be finalized automatically when settling.
                        </p>
                      )}
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold text-ink-soft">
                            {settlement.closing_balance >= 0 ? 'Driver pays now (SAR)' : 'Office pays now (SAR)'}
                          </span>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={settledAmount}
                            onChange={(e) => setSettledAmount(e.target.value)}
                            className="h-8 text-xs"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold text-ink-soft">Method</span>
                          <select
                            value={method}
                            onChange={(e) => setMethod(e.target.value as 'cash' | 'bank_transfer')}
                            className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs text-ink"
                          >
                            <option value="cash">Cash</option>
                            <option value="bank_transfer">Bank Transfer</option>
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold text-ink-soft">Reference</span>
                          <Input
                            type="text"
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder="Optional"
                            className="h-8 text-xs"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold text-ink-soft">Note</span>
                          <Input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Optional"
                            className="h-8 text-xs"
                          />
                        </label>
                      </div>

                      {settlement.driver_status === 'Leaving' && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-ink-soft">Write-off (SAR)</span>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={writeOff}
                              onChange={(e) => setWriteOff(e.target.value)}
                              placeholder="0"
                              className="h-8 text-xs"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-ink-soft">Write-off reason</span>
                            <Input
                              type="text"
                              value={writeOffReason}
                              onChange={(e) => setWriteOffReason(e.target.value)}
                              placeholder="Required if writing off"
                              className="h-8 text-xs"
                            />
                          </label>
                        </div>
                      )}

                      {settleError && (
                        <p role="alert" className="text-xs text-red-600 font-medium">
                          {settleError}
                        </p>
                      )}

                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSettleOpen(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={settling}
                          className="h-8 rounded-lg bg-navy hover:bg-navy-light text-white text-xs font-semibold"
                        >
                          {settling ? 'Settling…' : `Confirm (${formatSar(Number(settledAmount || 0))})`}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card className="border-line bg-surface">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Handovers This Month</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Confirmed', byStatus('confirmed'), 'text-emerald-600'],
              ['Waiting', byStatus('submitted'), 'text-amber-600'],
              ['Disputed', byStatus('disputed'), 'text-rose-600'],
            ].map(([label, amount, cls]) => (
              <div key={label as string} className="rounded-lg bg-zinc-50 dark:bg-zinc-900/50 p-2">
                <p className="text-xs text-zinc-500">{label}</p>
                <p className={`font-bold ${cls}`}>{money(amount as number)}</p>
              </div>
            ))}
          </div>
          {handed.length === 0 ? (
            <p className="text-zinc-400">No handovers this month.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {handed.map((h, i) => (
                <li key={i} className="flex justify-between gap-2 py-1.5">
                  <span>
                    {h.date} · {h.method === 'bank_transfer' ? 'bank transfer' : 'cash'}
                    {h.reference ? ` · ref ${h.reference}` : ''}
                    <span className="block text-xs text-zinc-500">
                      {HANDOVER_STATUS[h.status] ?? h.status}
                      {h.admin_note ? ` · ${h.admin_note}` : ''}
                    </span>
                  </span>
                  <span className="tabular-nums">{money(h.amount)}</span>
                </li>
              ))}
            </ul>
          )}

          {payouts.length > 0 && (
            <div className="pt-3 mt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Payouts Paid to Driver ({payouts.length})
              </p>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {payouts.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-2 py-1.5">
                    <span>
                      {p.date} · {p.payout_type.replace('_', ' ')} ·{' '}
                      {p.method === 'bank_transfer' ? 'bank transfer' : 'cash'}
                      {p.reference ? ` · ref ${p.reference}` : ''}
                      <span className="block text-xs text-zinc-500">
                        {p.driver_ack_status === 'acknowledged'
                          ? 'Driver confirmed receipt'
                          : p.driver_ack_status === 'disputed'
                            ? `Driver disputed${p.driver_ack_note ? `: ${p.driver_ack_note}` : ''}`
                            : 'Sent to driver'}
                        {p.notes ? ` · ${p.notes}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        +{money(p.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleVoidPayout(p.id)}
                        className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                      >
                        Void
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
