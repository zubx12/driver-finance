'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X, Car, Receipt, MapPin, History, Image as ImageIcon, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatSar } from '@/lib/format';
import { hasUploadedReceipt } from '@/lib/data/dailyLedger';

export interface EntryDetailData {
  kind: 'ride' | 'expense';
  id: string;
  date: string;
  createdAt?: string | null;
  amount: number;
  driverName: string | null;
  vehicleLabel?: string | null;
  chargedVehicleLabel?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  payerName?: string | null;
  reference?: string | null;
  route?: string | null;
  notes?: string | null;
  collectedBy?: string | null;
  collectedByRole?: string | null;
  collectedAt?: string | null;
  category?: string | null;
  description?: string | null;
  allocation?: string | null;
  reviewStatus?: string | null;
  paidBy?: string | null;
  receiptUrl?: string | null;
}

const PAID_BY_LABEL: Record<string, string> = {
  driver: 'Driver',
  company: 'Company',
  office: 'Office',
};

const REVIEW_LABEL: Record<string, string> = {
  unreviewed: 'Waiting for review',
  company_cost: 'Company cost',
  charged: 'Charged to vehicle',
};

function fmtTime(iso?: string | null) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Riyadh',
    });
  } catch {
    return iso;
  }
}

export function EntryDetailModal({
  entry,
  lookup,
  onClose,
  onOpenReceipt,
}: {
  entry?: EntryDetailData | null;
  lookup?: { type: 'ride' | 'expense'; id: string } | null;
  onClose: () => void;
  onOpenReceipt?: (path: string) => void;
}) {
  const [fetched, setFetched] = useState<{
    key: string;
    data: EntryDetailData | null;
    error: string | null;
  } | null>(null);

  const lookupKey = lookup ? `${lookup.type}:${lookup.id}` : '';

  useEffect(() => {
    if (!lookup) return;
    const key = `${lookup.type}:${lookup.id}`;
    const controller = new AbortController();
    fetch(
      `/api/admin/entry-detail?type=${encodeURIComponent(lookup.type)}&id=${encodeURIComponent(lookup.id)}`,
      { signal: controller.signal }
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.message ?? 'Could not load entry details.');
        return body as EntryDetailData;
      })
      .then((data) => setFetched({ key, data, error: null }))
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setFetched({
          key,
          data: null,
          error: err instanceof Error ? err.message : 'Could not load entry details.',
        });
      });
    return () => controller.abort();
  }, [lookup]);

  const activeEntry =
    entry ?? (lookup && fetched?.key === lookupKey ? fetched.data : null);
  const loadingLookup = Boolean(!entry && lookup && fetched?.key !== lookupKey);
  const lookupError = !entry && lookup && fetched?.key === lookupKey ? fetched.error : null;

  if (!entry && !lookup) return null;

  const isRide = (activeEntry?.kind ?? lookup?.type) === 'ride';

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/55 flex items-center justify-center p-4 print:hidden"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-surface dark:bg-zinc-900 border border-line shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-navy text-white">
          <div className="flex items-center gap-2.5">
            {isRide ? (
              <Car className="h-5 w-5 text-gold" strokeWidth={1.9} />
            ) : (
              <Receipt className="h-5 w-5 text-gold" strokeWidth={1.9} />
            )}
            <h2 className="text-base font-bold">
              {isRide ? 'Ride Details' : 'Expense Details'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {loadingLookup ? (
            <div className="py-10 text-center text-ink-soft">Loading entry details…</div>
          ) : lookupError ? (
            <div className="py-6 text-center text-danger">{lookupError}</div>
          ) : activeEntry ? (
            <>
              <div className="flex items-start justify-between gap-4 pb-3 border-b border-line">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                    {activeEntry.kind === 'ride'
                      ? activeEntry.paymentMethod || 'Ride'
                      : activeEntry.category || 'Expense'}
                  </p>
                  <p className="text-2xl font-bold text-ink tabular-nums mt-0.5">
                    {formatSar(activeEntry.amount)}
                  </p>
                  <p className="text-xs text-ink-soft mt-1">
                    Entry date: <strong className="text-ink">{activeEntry.date}</strong>
                    {activeEntry.createdAt && <> · Logged {fmtTime(activeEntry.createdAt)}</>}
                  </p>
                </div>
                {activeEntry.paymentStatus && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      activeEntry.paymentStatus === 'Outstanding'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    }`}
                  >
                    {activeEntry.paymentStatus}
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                  <dt className="text-ink-soft font-medium">Driver</dt>
                  <dd className="text-sm font-semibold text-ink mt-0.5">
                    {activeEntry.driverName ?? '—'}
                  </dd>
                </div>
                <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                  <dt className="text-ink-soft font-medium">Vehicle</dt>
                  <dd className="text-sm font-semibold text-ink mt-0.5">
                    {activeEntry.vehicleLabel ?? '—'}
                  </dd>
                </div>

                {activeEntry.kind === 'ride' ? (
                  <>
                    <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70 sm:col-span-2">
                      <dt className="text-ink-soft font-medium flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-navy dark:text-gold" />
                        Route
                      </dt>
                      <dd className="text-sm font-semibold text-ink mt-0.5">
                        {activeEntry.route || 'No route specified'}
                      </dd>
                    </div>

                    {activeEntry.paymentMethod === 'Voucher' && (
                      <>
                        <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                          <dt className="text-ink-soft font-medium flex items-center gap-1">
                            <Building2 className="h-3.5 w-3.5" />
                            Company / Payer
                          </dt>
                          <dd className="text-sm font-semibold text-ink mt-0.5">
                            {activeEntry.payerName ?? 'Unknown Payer'}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                          <dt className="text-ink-soft font-medium">Voucher Reference</dt>
                          <dd className="text-sm font-semibold text-ink mt-0.5">
                            {activeEntry.reference || '—'}
                          </dd>
                        </div>
                        {activeEntry.collectedBy && (
                          <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 p-3 border border-emerald-200/70 sm:col-span-2">
                            <dt className="text-emerald-800 dark:text-emerald-300 font-medium">
                              Collected Details
                            </dt>
                            <dd className="text-xs font-semibold text-emerald-950 dark:text-emerald-200 mt-0.5">
                              {activeEntry.collectedBy} ({activeEntry.collectedByRole ?? 'office'})
                              {activeEntry.collectedAt && ` · ${fmtTime(activeEntry.collectedAt)}`}
                            </dd>
                          </div>
                        )}
                      </>
                    )}

                    {activeEntry.notes && (
                      <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70 sm:col-span-2">
                        <dt className="text-ink-soft font-medium">Ride Notes</dt>
                        <dd className="text-sm text-ink mt-0.5">{activeEntry.notes}</dd>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                      <dt className="text-ink-soft font-medium">Paid By / Method</dt>
                      <dd className="text-sm font-semibold text-ink mt-0.5">
                        {PAID_BY_LABEL[activeEntry.paidBy ?? ''] ?? activeEntry.paidBy ?? '—'}
                        {activeEntry.paymentMethod ? ` · ${activeEntry.paymentMethod}` : ''}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70">
                      <dt className="text-ink-soft font-medium">Allocation / Review</dt>
                      <dd className="text-sm font-semibold text-ink mt-0.5">
                        {activeEntry.allocation ?? 'Vehicle'}
                        {activeEntry.reviewStatus && activeEntry.allocation !== 'Vehicle'
                          ? ` · ${REVIEW_LABEL[activeEntry.reviewStatus] ?? activeEntry.reviewStatus}`
                          : ''}
                      </dd>
                    </div>
                    {activeEntry.chargedVehicleLabel && (
                      <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70 sm:col-span-2">
                        <dt className="text-ink-soft font-medium">Charged To Vehicle</dt>
                        <dd className="text-sm font-semibold text-ink mt-0.5">
                          {activeEntry.chargedVehicleLabel}
                        </dd>
                      </div>
                    )}
                    <div className="rounded-xl bg-canvas dark:bg-zinc-950 p-3 border border-line/70 sm:col-span-2">
                      <dt className="text-ink-soft font-medium">Description / Trip Note</dt>
                      <dd className="text-sm text-ink mt-0.5">
                        {activeEntry.description || 'No description'}
                      </dd>
                    </div>
                  </>
                )}
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                <Link
                  href={`/admin/audit?record=${activeEntry.id}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy dark:text-gold hover:underline"
                >
                  <History className="h-3.5 w-3.5" />
                  View Audit History
                </Link>
                <div className="flex items-center gap-2">
                  {hasUploadedReceipt(activeEntry.receiptUrl) && onOpenReceipt && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-8 text-xs"
                      onClick={() => onOpenReceipt(activeEntry.receiptUrl!)}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Open Receipt
                    </Button>
                  )}
                  <Button type="button" size="sm" onClick={onClose} className="h-8 text-xs bg-navy text-white">
                    Close
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
