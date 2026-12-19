'use client';

import { useState } from 'react';
import { Building2, Wallet, X } from 'lucide-react';
import { db, type LocalRide } from '@/lib/db/dexie';
import { createClient } from '@/lib/supabase/client';
import { formatSar } from '@/lib/format';
import { friendlyDriverError } from '@/lib/driver/friendlyError';
import { useToast } from '@/components/ui/ToastProvider';

const serverId = (id: string) => id.replace(/^srv-/, '');

export function VoucherCollectModal({
  ride,
  companyName,
  onClose,
}: {
  ride: LocalRide | null;
  companyName?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<'driver' | 'office' | null>(null);

  if (!ride) return null;

  const choose = async (mode: 'driver' | 'office') => {
    setBusy(mode);
    try {
      const current = await db.rides.get(ride.id);
      const isSynced = current?.syncStatus === 'synced';
      const supabase = createClient();

      if (mode === 'driver') {
        if (isSynced) {
          const { error } = await supabase.rpc('collect_voucher', {
            p_ride_id: serverId(ride.id),
          });
          if (error) throw new Error(error.message);
        }
        await db.rides.update(ride.id, {
          paymentStatus: 'Collected',
          collectionMode: 'driver',
        });
        toast.success(
          'Cash Collected',
          `${formatSar(ride.amount)}${companyName ? ` from ${companyName}` : ''} · Added to your cash in hand`
        );
      } else {
        if (isSynced) {
          const { error } = await supabase.rpc('set_voucher_collection_mode', {
            p_ride_id: serverId(ride.id),
            p_mode: 'office',
          });
          if (error) throw new Error(error.message);
        }
        await db.rides.update(ride.id, {
          collectionMode: 'office',
        });
        toast.success(
          'Marked for Office Collection',
          `${formatSar(ride.amount)}${companyName ? ` (${companyName})` : ''} · Office will collect directly`
        );
      }
      onClose();
    } catch (err) {
      toast.error('Could Not Update Voucher', friendlyDriverError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => !busy && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md bg-surface dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl border border-line p-5 pb-8 sm:pb-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">
              Receive Voucher
            </p>
            <h2 className="text-lg font-bold text-ink mt-0.5 tabular-nums">
              {formatSar(ride.amount)}
              {companyName ? ` · ${companyName}` : ''}
            </h2>
            <p className="text-xs text-ink-soft mt-0.5">
              {ride.date}
              {ride.route ? ` · ${ride.route}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-ink-soft hover:text-ink cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void choose('driver')}
            className="w-full flex items-center gap-3.5 p-4 rounded-2xl border-2 border-navy bg-navy text-white text-left hover:bg-navy-deep disabled:opacity-60 cursor-pointer"
          >
            <div className="h-11 w-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Wallet className="h-6 w-6 text-gold" strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {busy === 'driver' ? 'Saving…' : 'I Collected Cash'}
              </p>
              <p className="text-xs text-white/80 mt-0.5">
                Customer paid me cash · adds to my cash in hand
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void choose('office')}
            className="w-full flex items-center gap-3.5 p-4 rounded-2xl border-2 border-line bg-canvas text-ink text-left hover:border-navy/40 disabled:opacity-60 cursor-pointer"
          >
            <div className="h-11 w-11 rounded-xl bg-navy/10 flex items-center justify-center shrink-0">
              <Building2 className="h-6 w-6 text-navy dark:text-gold" strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {busy === 'office' ? 'Saving…' : 'Office Will Collect'}
              </p>
              <p className="text-xs text-ink-soft mt-0.5">
                Company pays the office directly · not my cash
              </p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
