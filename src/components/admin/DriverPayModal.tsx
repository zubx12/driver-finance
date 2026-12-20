'use client';

import { useState } from 'react';
import { SendHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { riyadhToday } from '@/lib/dates';
import { recordDriverPayout, type PayoutType } from '@/lib/data/settlements';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';

const PAYOUT_TYPES: { value: PayoutType; label: string }[] = [
  { value: 'salary', label: 'Salary' },
  { value: 'commission', label: 'Commission Payout' },
  { value: 'advance', label: 'Mid-Month Advance' },
  { value: 'reimbursement', label: 'Expense Refund' },
  { value: 'final_clearance', label: 'Final Clearance' },
];

interface DriverPayModalProps {
  driverId: string;
  driverName: string;
  /** Positive amount the company owes the driver (i.e. abs(running_balance) when < 0). */
  suggestedAmount?: number;
  /** Highlight button as primary action when company owes driver. */
  primary?: boolean;
  label?: string;
  periodMonth?: string;
  onPaid: () => void;
}

export function DriverPayModal({
  driverId,
  driverName,
  suggestedAmount,
  primary = false,
  label,
  periodMonth,
  onPaid,
}: DriverPayModalProps) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [payoutDate, setPayoutDate] = useState(riyadhToday());
  const [payoutType, setPayoutType] = useState<PayoutType>('salary');
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('bank_transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const openModal = () => {
    setAmount(
      suggestedAmount && suggestedAmount > 0
        ? String(Math.round(suggestedAmount * 100) / 100)
        : ''
    );
    setPayoutDate(riyadhToday());
    setPayoutType(suggestedAmount && suggestedAmount > 0 ? 'commission' : 'advance');
    setMethod('bank_transfer');
    setReference('');
    setNotes('');
    setError(null);
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a payout amount greater than 0.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordDriverPayout({
        driverId,
        amount: num,
        payoutDate,
        payoutType,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        periodMonth,
      });
      setOpen(false);
      toast.success(`Paid ${formatSar(num)} to ${driverName}`);
      onPaid();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payout could not be recorded.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={primary ? 'default' : 'outline'}
        onClick={openModal}
        className={
          primary
            ? 'h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white gap-1.5 text-xs font-semibold shrink-0'
            : 'h-9 rounded-lg gap-1.5 text-xs font-semibold shrink-0'
        }
      >
        <SendHorizontal className="h-3.5 w-3.5" />
        {label ?? (primary ? 'Pay Driver' : 'Pay Advance')}
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-driver-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div>
                <h2 id="pay-driver-title" className="text-base font-bold text-ink">
                  Pay Driver
                </h2>
                <p className="text-xs text-ink-soft">
                  Office sends money to {driverName} (notifies phone if enabled)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-soft hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {suggestedAmount && suggestedAmount > 0 ? (
                <p className="text-xs text-ink-soft bg-emerald-50/70 dark:bg-emerald-950/25 rounded-lg px-3 py-2 border border-emerald-200 dark:border-emerald-900/40">
                  Company owes {driverName}:{' '}
                  <strong className="text-emerald-800 dark:text-emerald-300">
                    {formatSar(suggestedAmount)}
                  </strong>
                </p>
              ) : (
                <p className="text-xs text-ink-soft bg-zinc-50 dark:bg-zinc-900/40 rounded-lg px-3 py-2 border border-line">
                  An advance increases the driver&apos;s balance and is deducted automatically from upcoming earnings.
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Amount (SAR)</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="h-9"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Date</span>
                  <Input
                    type="date"
                    max={riyadhToday()}
                    required
                    value={payoutDate}
                    onChange={(e) => setPayoutDate(e.target.value)}
                    className="h-9"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">Payout Type</span>
                <select
                  value={payoutType}
                  onChange={(e) => setPayoutType(e.target.value as PayoutType)}
                  className="h-9 w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 text-sm text-ink"
                >
                  {PAYOUT_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-ink-soft block">Method</span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['bank_transfer', 'Bank Transfer'],
                      ['cash', 'Cash'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMethod(val)}
                      className={`h-9 rounded-lg border text-xs font-semibold cursor-pointer ${
                        method === val
                          ? 'bg-navy text-white border-navy'
                          : 'border-line text-ink-soft hover:bg-zinc-50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">
                  Transfer / Receipt Ref (optional)
                </span>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. IBAN-8821 or Voucher #"
                  className="h-9"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">Notes (optional)</span>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. December commission payout"
                  className="h-9"
                />
              </label>

              {error && <p className="text-xs font-medium text-red-600">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  {saving ? 'Saving…' : 'Confirm Payout'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
