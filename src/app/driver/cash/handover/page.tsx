'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowUpFromLine } from 'lucide-react';
import { riyadhToday } from '@/lib/dates';
import { db } from '@/lib/db/dexie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDriver } from '@/contexts/DriverContext';
import { useToast } from '@/components/ui/ToastProvider';
import { formatSar } from '@/lib/format';

const RECIPIENTS = ['Office Manager', 'Cashier', 'Supervisor', 'Other'] as const;

export default function CashHandoverPage() {
  const router = useRouter();
  const toast = useToast();
  const { driverId, vehicleId } = useDriver();

  const [amount, setAmount] = useState('');
  const [handedTo, setHandedTo] = useState<string>('Office Manager');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const amountNum = Number(amount);
  const canSubmit = !isSubmitting && amount.trim() !== '' && !Number.isNaN(amountNum) && amountNum > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    try {
      await db.cashHandovers.add({
        id: crypto.randomUUID(),
        date: riyadhToday(),
        amount: amountNum,
        handedTo,
        reference: reference.trim(),
        notes: notes.trim(),
        driverId,
        vehicleId: vehicleId ?? undefined,
        syncStatus: 'pending' as const,
        createdAt: Date.now(),
      });
      import('@/lib/sync/sync-engine').then(({ runSync }) => runSync()).catch(() => {});
      toast.success(
        'Cash Sent to Office',
        `You gave ${formatSar(amountNum)} to ${handedTo} (waiting office confirm)`
      );
      router.push('/driver/cash');
    } catch {
      toast.error('Could Not Save Handover', 'Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-canvas dark:bg-zinc-950">
      <header className="flex items-center h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950 sticky top-0 z-10">
        <Link href="/driver/cash" className="mr-3 p-1 text-ink-soft hover:text-ink">
          <ArrowLeft className="h-6 w-6" />
        </Link>
        <h1 className="font-bold text-lg text-ink">Give Cash to Office</h1>
      </header>

      <main className="flex-1 p-4 pb-28">
        <form onSubmit={handleSubmit} className="space-y-4">
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2">
            <Label htmlFor="amount" className="text-sm font-semibold text-ink">
              Amount *
            </Label>
            <div className="relative">
              <Input
                id="amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="text-3xl h-16 pl-4 pr-14 font-bold rounded-xl tabular-nums"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-soft">
                SAR
              </span>
            </div>
          </section>

          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-3">
            <Label className="text-sm font-semibold text-ink block">Who did you give it to? *</Label>
            <div className="grid grid-cols-2 gap-2">
              {RECIPIENTS.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setHandedTo(name)}
                  className={`h-12 rounded-xl border-2 text-sm font-bold cursor-pointer ${
                    handedTo === name
                      ? 'border-navy bg-navy text-white'
                      : 'border-line bg-canvas text-ink-soft hover:border-navy/40'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </section>

          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="reference" className="text-sm font-medium text-ink-soft">
                Receipt # (Optional)
              </Label>
              <Input
                id="reference"
                type="text"
                placeholder="REC-123"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="h-12 rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes" className="text-sm font-medium text-ink-soft">
                Note (Optional)
              </Label>
              <Input
                id="notes"
                type="text"
                placeholder="Optional note"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="h-12 rounded-xl"
              />
            </div>
          </section>

          <Button
            type="submit"
            disabled={!canSubmit}
            className="w-full h-14 text-base font-bold rounded-xl bg-navy hover:bg-navy-deep text-white gap-2 disabled:opacity-50"
          >
            <ArrowUpFromLine className="h-5 w-5" />
            {isSubmitting ? 'Sending…' : 'Send Cash to Office'}
          </Button>
        </form>
      </main>
    </div>
  );
}
