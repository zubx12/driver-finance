'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X,
  Car,
  Receipt,
  MapPin,
  History,
  Image as ImageIcon,
  Building2,
  Pencil,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import { hasUploadedReceipt } from '@/lib/data/dailyLedger';
import { invalidateRangeReportsCache } from '@/lib/data/rangeReports';
import { useToast } from '@/components/ui/ToastProvider';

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
  originalAmount?: number | null;
  adminEditedAt?: string | null;
  adminEditReason?: string | null;
}

interface EditDraft {
  key: string;
  amount: string;
  date: string;
  paymentMethod: string;
  payerName: string;
  reference: string;
  route: string;
  notes: string;
  category: string;
  description: string;
  paidBy: string;
  reason: string;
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
  onSaved,
}: {
  entry?: EntryDetailData | null;
  lookup?: { type: 'ride' | 'expense'; id: string } | null;
  onClose: () => void;
  onOpenReceipt?: (path: string) => void;
  onSaved?: () => void;
}) {
  const toast = useToast();
  const [fetched, setFetched] = useState<{
    key: string;
    data: EntryDetailData | null;
    error: string | null;
  } | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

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

  const currentKey = activeEntry ? `${activeEntry.kind}:${activeEntry.id}` : '';
  const isEditing = Boolean(draft && draft.key === currentKey);
  const isRide = (activeEntry?.kind ?? lookup?.type) === 'ride';

  const handleClose = () => {
    setDraft(null);
    setSaveError(null);
    onClose();
  };

  const startEditing = () => {
    if (!activeEntry) return;
    setSaveError(null);
    setDraft({
      key: `${activeEntry.kind}:${activeEntry.id}`,
      amount: String(activeEntry.amount),
      date: activeEntry.date,
      paymentMethod:
        activeEntry.paymentMethod || (activeEntry.kind === 'ride' ? 'Cash' : 'Cash'),
      payerName: activeEntry.payerName ?? '',
      reference: activeEntry.reference ?? '',
      route: activeEntry.route ?? '',
      notes: activeEntry.notes ?? '',
      category: activeEntry.category ?? 'Fuel',
      description: activeEntry.description ?? '',
      paidBy: activeEntry.paidBy ?? 'driver',
      reason: '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEntry || !draft || saving) return;

    const numAmt = Number(draft.amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setSaveError('Enter a valid amount greater than zero.');
      return;
    }
    if (!draft.reason.trim()) {
      setSaveError('Enter a reason for this correction (saved to audit log).');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch('/api/admin/edit-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: activeEntry.kind,
          id: activeEntry.id,
          amount: numAmt,
          date: draft.date,
          reason: draft.reason.trim(),
          paymentMethod: draft.paymentMethod,
          payerName: draft.payerName.trim() || null,
          reference: draft.reference.trim() || null,
          route: draft.route.trim() || null,
          notes: draft.notes.trim() || null,
          category: draft.category.trim(),
          description: draft.description.trim() || null,
          paidBy: draft.paidBy,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        mode?: string;
        delta?: number;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(body.message ?? 'Could not save correction.');
      }

      invalidateRangeReportsCache();
      setDraft(null);
      if (body.mode === 'adjusted') {
        toast.info(
          'Closed Month Adjustment Posted',
          `Month was settled/finalized — adjustment of ${formatSar(body.delta ?? 0)} was added to the current open month.`
        );
      } else {
        toast.success(
          `${activeEntry.kind === 'ride' ? 'Ride' : 'Expense'} Updated`,
          `Saved ${formatSar(numAmt)} (logged as Edited by Admin).`
        );
      }
      onSaved?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save correction.';
      setSaveError(msg);
      toast.error('Correction Failed', msg);
    } finally {
      setSaving(false);
    }
  };

  const draftAmountNum = draft ? Number(draft.amount) : 0;
  const amountDelta =
    activeEntry && draft && Number.isFinite(draftAmountNum)
      ? Math.round((draftAmountNum - activeEntry.amount) * 100) / 100
      : 0;

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/55 flex items-center justify-center p-4 print:hidden"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-surface dark:bg-zinc-900 border border-line shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-navy text-white sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            {isRide ? (
              <Car className="h-5 w-5 text-gold" strokeWidth={1.9} />
            ) : (
              <Receipt className="h-5 w-5 text-gold" strokeWidth={1.9} />
            )}
            <h2 className="text-base font-bold">
              {isEditing
                ? `Edit ${isRide ? 'Ride' : 'Expense'}`
                : isRide
                  ? 'Ride Details'
                  : 'Expense Details'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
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
          ) : activeEntry && isEditing && draft ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  Original: <strong className="tabular-nums">{formatSar(activeEntry.amount)}</strong>
                  {' · '}
                  {activeEntry.driverName ?? 'Driver'}
                </span>
                {amountDelta !== 0 && (
                  <span
                    className={`font-bold tabular-nums ${
                      amountDelta > 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {amountDelta > 0 ? `+${formatSar(amountDelta)}` : formatSar(amountDelta)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Amount (SAR) *</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={draft.amount}
                    onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                    className="h-9 font-bold tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Date *</span>
                  <Input
                    type="date"
                    max={riyadhToday()}
                    required
                    value={draft.date}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                    className="h-9"
                  />
                </label>
              </div>

              {activeEntry.kind === 'ride' ? (
                <>
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-ink-soft block">Payment Type</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['Cash', 'Voucher'] as const).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setDraft({ ...draft, paymentMethod: pm })}
                          className={`h-9 rounded-lg border text-xs font-semibold cursor-pointer ${
                            draft.paymentMethod === pm
                              ? 'bg-navy text-white border-navy'
                              : 'border-line text-ink-soft'
                          }`}
                        >
                          {pm === 'Voucher' ? 'V (Company Voucher)' : 'Cash'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {draft.paymentMethod === 'Voucher' && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-ink-soft">Company / Payer</span>
                        <Input
                          value={draft.payerName}
                          onChange={(e) => setDraft({ ...draft, payerName: e.target.value })}
                          placeholder="e.g. Meboob"
                          className="h-9"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-ink-soft">Voucher Ref</span>
                        <Input
                          value={draft.reference}
                          onChange={(e) => setDraft({ ...draft, reference: e.target.value })}
                          placeholder="Optional"
                          className="h-9"
                        />
                      </label>
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Route</span>
                    <Input
                      value={draft.route}
                      onChange={(e) => setDraft({ ...draft, route: e.target.value })}
                      placeholder="e.g. Makkah -> Madinah"
                      className="h-9"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Ride Notes</span>
                    <Input
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      placeholder="Optional note"
                      className="h-9"
                    />
                  </label>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-ink-soft">Category *</span>
                      <Input
                        required
                        value={draft.category}
                        onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                        className="h-9"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-ink-soft">Paid By</span>
                      <select
                        value={draft.paidBy}
                        onChange={(e) => setDraft({ ...draft, paidBy: e.target.value })}
                        className="h-9 w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-sm"
                      >
                        <option value="driver">Driver</option>
                        <option value="company">Company</option>
                        <option value="office">Office</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-ink-soft block">Method</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(['Cash', 'Card', 'Transfer'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDraft({ ...draft, paymentMethod: m })}
                          className={`h-9 rounded-lg border text-xs font-semibold cursor-pointer ${
                            draft.paymentMethod === m
                              ? 'bg-navy text-white border-navy'
                              : 'border-line text-ink-soft'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Description</span>
                    <Input
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                      placeholder="Optional details"
                      className="h-9"
                    />
                  </label>
                </>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink-soft">
                  Reason for Correction * (shown in audit &amp; print)
                </span>
                <Input
                  required
                  value={draft.reason}
                  onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
                  placeholder="e.g. Driver entered 500 instead of 400"
                  className="h-9"
                />
              </label>

              {saveError && (
                <p role="alert" className="text-xs font-semibold text-danger">
                  {saveError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-line">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDraft(null);
                    setSaveError(null);
                  }}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-navy hover:bg-navy-deep text-white gap-1.5"
                >
                  <Check className="h-3.5 w-3.5" />
                  {saving ? 'Saving…' : 'Save Correction'}
                </Button>
              </div>
            </form>
          ) : activeEntry ? (
            <>
              {activeEntry.adminEditedAt && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs space-y-0.5">
                  <p className="font-bold text-amber-900 dark:text-amber-300">
                    Edited by Admin
                    {activeEntry.originalAmount != null &&
                    activeEntry.originalAmount !== activeEntry.amount
                      ? ` · Was ${formatSar(activeEntry.originalAmount)}`
                      : ''}
                  </p>
                  {activeEntry.adminEditReason && (
                    <p className="text-amber-800 dark:text-amber-400">
                      Reason: {activeEntry.adminEditReason}
                    </p>
                  )}
                </div>
              )}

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
                  onClick={handleClose}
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
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5 h-8 text-xs border-navy/30 text-navy dark:text-gold"
                    onClick={startEditing}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button type="button" size="sm" onClick={handleClose} className="h-8 text-xs bg-navy text-white">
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
