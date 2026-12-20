'use client';

import { useState } from 'react';
import { Banknote, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { riyadhToday } from '@/lib/dates';
import { recordAdminHandover } from '@/lib/data/settlements';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';

interface DriverRecordHandoverModalProps {
  driverId: string;
  driverName: string;
  suggestedAmount?: number;
  variant?: 'default' | 'outline';
  label?: string;
  onRecorded: () => void;
}

export function DriverRecordHandoverModal({
  driverId,
  driverName,
  suggestedAmount,
  variant = 'default',
  label = 'Receive Cash',
  onRecorded,
}: DriverRecordHandoverModalProps) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [handoverDate, setHandoverDate] = useState(riyadhToday());
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('cash');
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
    setHandoverDate(riyadhToday());
    setMethod('cash');
    setReference('');
    setNotes('');
    setError(null);
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a handover amount greater than 0.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordAdminHandover({
        driverId,
        amount: num,
        handoverDate,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setOpen(false);
      toast.success(`Handover ${formatSar(num)} recorded for ${driverName}`);
      onRecorded();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Handover could not be saved.';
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
        variant={variant}
        onClick={openModal}
        className={
          variant === 'default'
            ? 'h-9 rounded-lg bg-navy hover:bg-navy-light text-white gap-1.5 text-xs font-semibold shrink-0'
            : 'h-9 rounded-lg gap-1.5 text-xs font-semibold shrink-0'
        }
      >
        <Banknote className="h-4 w-4" />
        {label}
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-handover-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div>
                <h2 id="record-handover-title" className="text-base font-bold text-ink">
                  Record Cash Handover
                </h2>
                <p className="text-xs text-ink-soft">
                  Confirmed immediately for {driverName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-soft hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {suggestedAmount && suggestedAmount > 0 ? (
                <p className="text-xs text-ink-soft bg-zinc-50 dark:bg-zinc-900/40 rounded-lg px-3 py-2 border border-line">
                  Current balance owed by driver:{' '}
                  <strong className="text-ink">{formatSar(suggestedAmount)}</strong>
                </p>
              ) : null}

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
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="h-9"
                  />
                </label>
              </div>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-ink-soft block">Method</span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['cash', 'Cash'],
                      ['bank_transfer', 'Bank Transfer'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMethod(val)}
                      className={`h-9 rounded-lg border text-xs font-semibold ${
                        method === val
                          ? 'bg-navy text-white border-navy'
                          : 'border-line bg-surface text-ink hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">
                  Reference (optional)
                </span>
                <Input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Receipt # or bank ref"
                  className="h-9"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">Notes (optional)</span>
                <Input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional remark"
                  className="h-9"
                />
              </label>

              {error && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setOpen(false)}
                  className="h-9 rounded-lg text-xs font-semibold"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="h-9 rounded-lg bg-navy hover:bg-navy-light text-white text-xs font-semibold"
                >
                  {saving ? 'Saving…' : 'Confirm Handover'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
