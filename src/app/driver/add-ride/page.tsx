'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  CheckCircle2,
  Camera,
  Image as ImageIcon,
  Wallet,
  FileText,
  MapPin,
  Receipt,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { db } from '@/lib/db/dexie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDriver } from '@/contexts/DriverContext';
import { useToast } from '@/components/ui/ToastProvider';
import { DriverFormAlert } from '@/components/driver/DriverFormAlert';
import { formatSar } from '@/lib/format';
import { compressReceiptImage } from '@/lib/media/compressImage';

const QUICK_ROUTES = [
  'Jeddah → Makkah',
  'Makkah → Jeddah',
  'Makkah → Madinah',
  'Madinah → Makkah',
  'Makkah Ziyarat',
  'Taif Ziyarat',
  'Madinah Ziyarat',
  'City Trip',
] as const;

export default function AddRidePage() {
  const router = useRouter();
  const toast = useToast();
  const { driverId, vehicleId } = useDriver();

  const [revenueType, setRevenueType] = useState<'CASH' | 'VOUCHER'>('CASH');
  const [revenue, setRevenue] = useState('');
  const [route, setRoute] = useState('');
  const [voucherPhotoPreview, setVoucherPhotoPreview] = useState<string | null>(null);

  // Voucher fields
  const [payerId, setPayerId] = useState('');
  const [addingPayer, setAddingPayer] = useState(false);
  const [newPayerName, setNewPayerName] = useState('');
  const [voucherReference, setVoucherReference] = useState('');
  const [collectionMode, setCollectionMode] = useState<'office' | 'driver'>('office');

  // Optional Ride Note inside compact "More Details"
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const voucherFileInputRef = useRef<HTMLInputElement>(null);

  const payers = useLiveQuery(() => db.payers.toArray(), [], []);

  const handleVoucherPhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    try {
      const compressed = await compressReceiptImage(file);
      setVoucherPhotoPreview(compressed);
    } catch {
      setFormError('Could not read voucher photo. Please try another.');
    }
  };

  const resolveOrCreateLocalPayer = async (rawName: string) => {
    const clean = rawName.trim().replace(/\s+/g, ' ');
    if (!clean) return null;
    const existing = payers.find((p) => p.name.trim().toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    const created = {
      id: crypto.randomUUID(),
      name: clean,
      type: 'Organization' as const,
      createdAt: Date.now(),
      source: 'local' as const,
    };
    await db.payers.add(created);
    return created;
  };

  const handleAddPayer = async () => {
    const payer = await resolveOrCreateLocalPayer(newPayerName);
    if (!payer) return;
    setPayerId(payer.id);
    setNewPayerName('');
    setAddingPayer(false);
  };

  const amountNum = Number(revenue);
  const hasVoucherPayer =
    revenueType !== 'VOUCHER' || Boolean(payerId) || (addingPayer && newPayerName.trim().length > 0);

  const isRideValid =
    revenue.trim() !== '' &&
    !Number.isNaN(amountNum) &&
    amountNum > 0 &&
    hasVoucherPayer;

  const saveRide = async (goToAddExpense: boolean) => {
    if (isSubmitting) return;
    if (!isRideValid) {
      setFormError('Enter a valid ride amount and required voucher details.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      let resolvedPayerId: string | undefined;
      let resolvedPayerName: string | undefined;

      if (revenueType === 'VOUCHER') {
        if (addingPayer && newPayerName.trim()) {
          const created = await resolveOrCreateLocalPayer(newPayerName);
          resolvedPayerId = created?.id;
          resolvedPayerName = created?.name;
        } else if (payerId) {
          resolvedPayerId = payerId;
          resolvedPayerName = payers.find((p) => p.id === payerId)?.name;
        }
      }

      const now = Date.now();
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
      const time = new Date().toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
      });

      const trimmedRoute = route.trim() || undefined;
      const ride = {
        id: crypto.randomUUID(),
        date: today,
        time,
        amount: amountNum,
        revenueType,
        paymentStatus: revenueType === 'CASH' ? ('Received' as const) : ('Outstanding' as const),
        payerId: resolvedPayerId,
        payerName: resolvedPayerName,
        voucherReference: revenueType === 'VOUCHER' ? voucherReference.trim() || undefined : undefined,
        route: trimmedRoute,
        notes: notes.trim() || undefined,
        collectionMode: revenueType === 'VOUCHER' ? collectionMode : undefined,
        evidenceImageBase64: revenueType === 'VOUCHER' ? voucherPhotoPreview || undefined : undefined,
        driverId,
        vehicleId: vehicleId ?? undefined,
        syncStatus: 'pending' as const,
        createdAt: now,
      };

      await db.rides.add(ride);

      import('@/lib/sync/sync-engine').then(({ runSync }) => runSync()).catch(() => {});
      const offlineTag =
        typeof navigator !== 'undefined' && !navigator.onLine ? ' · Saved on phone' : '';
      const rideLabel =
        revenueType === 'CASH'
          ? 'Cash'
          : `${resolvedPayerName || 'Voucher'}${collectionMode === 'office' ? ' (Office collects)' : ''}`;

      toast.success(
        'Ride Saved',
        `${formatSar(amountNum)} · ${rideLabel}${trimmedRoute ? ` · ${trimmedRoute}` : ''}${offlineTag}`
      );

      if (goToAddExpense) {
        const nextUrl = trimmedRoute
          ? `/driver/add-expense?trip=${encodeURIComponent(trimmedRoute)}`
          : '/driver/add-expense';
        router.push(nextUrl);
      } else {
        router.push('/driver');
      }
    } catch {
      toast.error('Could Not Save Ride', 'Please check your entries and try again.');
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void saveRide(false);
  };

  return (
    <div className="flex flex-col min-h-screen bg-canvas dark:bg-zinc-950">
      <header className="flex items-center h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950 sticky top-0 z-10">
        <Link href="/driver" className="mr-3 p-1 text-ink-soft hover:text-ink">
          <ArrowLeft className="h-6 w-6" />
        </Link>
        <h1 className="font-bold text-lg text-ink">Add Ride</h1>
      </header>

      <main className="flex-1 p-4 pb-28">
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Payment Type */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRevenueType('CASH')}
              className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-2xl border-2 font-bold text-base cursor-pointer ${
                revenueType === 'CASH'
                  ? 'border-navy bg-navy text-white'
                  : 'border-line bg-surface text-ink-soft hover:border-navy/40'
              }`}
            >
              <Wallet className={`h-6 w-6 ${revenueType === 'CASH' ? 'text-gold' : ''}`} strokeWidth={2} />
              Cash
            </button>
            <button
              type="button"
              onClick={() => setRevenueType('VOUCHER')}
              className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-2xl border-2 font-bold text-base cursor-pointer ${
                revenueType === 'VOUCHER'
                  ? 'border-navy bg-navy text-white'
                  : 'border-line bg-surface text-ink-soft hover:border-navy/40'
              }`}
            >
              <FileText className={`h-6 w-6 ${revenueType === 'VOUCHER' ? 'text-gold' : ''}`} strokeWidth={2} />
              Voucher
            </button>
          </div>

          {/* 2. Amount */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2">
            <Label htmlFor="revenue" className="text-sm font-semibold text-ink">
              Amount *
            </Label>
            <div className="relative">
              <Input
                id="revenue"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0"
                required
                autoFocus
                value={revenue}
                onChange={(e) => {
                  setRevenue(e.target.value);
                  setFormError(null);
                }}
                className="text-3xl h-16 pl-4 pr-14 font-bold rounded-xl tabular-nums"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-soft">
                SAR
              </span>
            </div>
          </section>

          {/* 3. Route (1-tap chips or custom input) */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2.5">
            <Label htmlFor="ride-route" className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-navy dark:text-gold" />
              Route (Optional)
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ROUTES.map((preset) => {
                const active = route === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRoute(active ? '' : preset)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                      active
                        ? 'border-navy bg-navy text-white'
                        : 'border-line bg-canvas text-ink-soft hover:border-navy/40'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <Input
              id="ride-route"
              type="text"
              placeholder="From → To"
              value={route}
              onChange={(e) => setRoute(e.target.value)}
              className="h-12 rounded-xl"
            />
          </section>

          {/* 4. Voucher Details (only when Voucher selected) */}
          {revenueType === 'VOUCHER' && (
            <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-4">
              <div className="space-y-2">
                <Label htmlFor="payerId" className="text-sm font-semibold text-ink">
                  Company / Payer *
                </Label>
                <select
                  id="payerId"
                  value={addingPayer ? 'ADD_NEW' : payerId}
                  onChange={(e) => {
                    if (e.target.value === 'ADD_NEW') {
                      setAddingPayer(true);
                      setPayerId('');
                    } else {
                      setAddingPayer(false);
                      setNewPayerName('');
                      setPayerId(e.target.value);
                    }
                  }}
                  required={!addingPayer}
                  className="flex h-12 w-full rounded-xl border border-line bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy/25 dark:bg-zinc-950"
                >
                  <option value="" disabled>
                    Choose company
                  </option>
                  {payers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <option value="ADD_NEW">+ Add new company</option>
                </select>

                {addingPayer && (
                  <div className="flex gap-2 pt-1">
                    <Input
                      type="text"
                      placeholder="Company name"
                      value={newPayerName}
                      onChange={(e) => setNewPayerName(e.target.value)}
                      className="h-11 rounded-xl flex-1"
                    />
                    <Button type="button" onClick={handleAddPayer} className="h-11 px-4 rounded-xl bg-navy text-white">
                      Add
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="voucherRef" className="text-sm font-medium text-ink-soft">
                  Voucher # (Optional)
                </Label>
                <Input
                  id="voucherRef"
                  type="text"
                  placeholder="12345"
                  value={voucherReference}
                  onChange={(e) => setVoucherReference(e.target.value)}
                  className="h-12 rounded-xl"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-semibold text-ink-soft block">
                  Who collects this voucher?
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCollectionMode('office')}
                    className={`p-3 rounded-xl border-2 text-left cursor-pointer ${
                      collectionMode === 'office'
                        ? 'border-navy bg-navy text-white'
                        : 'border-line bg-canvas text-ink-soft hover:border-navy/40'
                    }`}
                  >
                    <p className="text-xs font-bold">Office Collects</p>
                    <p className={`text-[10px] mt-0.5 ${collectionMode === 'office' ? 'text-white/80' : 'text-ink-soft'}`}>
                      Company pays office
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectionMode('driver')}
                    className={`p-3 rounded-xl border-2 text-left cursor-pointer ${
                      collectionMode === 'driver'
                        ? 'border-navy bg-navy text-white'
                        : 'border-line bg-canvas text-ink-soft hover:border-navy/40'
                    }`}
                  >
                    <p className="text-xs font-bold">I Collect Cash</p>
                    <p className={`text-[10px] mt-0.5 ${collectionMode === 'driver' ? 'text-white/80' : 'text-ink-soft'}`}>
                      Customer pays me
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold text-ink-soft mb-2 block">
                  Voucher Paper Photo (Optional)
                </Label>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  ref={voucherFileInputRef}
                  onChange={handleVoucherPhotoCapture}
                />
                {!voucherPhotoPreview ? (
                  <button
                    type="button"
                    onClick={() => voucherFileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 border-2 border-dashed border-line rounded-xl h-14 bg-canvas text-sm font-semibold text-navy dark:text-gold hover:border-navy/40 cursor-pointer"
                  >
                    <Camera className="h-5 w-5" />
                    Tap to snap voucher paper
                  </button>
                ) : (
                  <div className="relative rounded-xl overflow-hidden border border-line">
                    <img
                      src={voucherPhotoPreview}
                      alt="Voucher paper"
                      className="w-full h-36 object-cover"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="absolute bottom-2 right-2 bg-white text-ink"
                      onClick={() => voucherFileInputRef.current?.click()}
                    >
                      <ImageIcon className="h-4 w-4 mr-1.5" /> Change
                    </Button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 5. More Details (Ride Note only — zero expense clutter) */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl border border-line overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMoreDetails((v) => !v)}
              aria-expanded={showMoreDetails}
              className="w-full flex items-center justify-between px-4 py-3 text-left cursor-pointer hover:bg-canvas/60"
            >
              <span className="text-sm font-semibold text-ink-soft">
                More details (optional)
              </span>
              {showMoreDetails ? (
                <ChevronUp className="h-4 w-4 text-ink-soft" />
              ) : (
                <ChevronDown className="h-4 w-4 text-ink-soft" />
              )}
            </button>
            {showMoreDetails && (
              <div className="p-4 pt-2 border-t border-line space-y-1.5">
                <Label htmlFor="notes" className="text-xs font-medium text-ink-soft">
                  Ride Note (Optional)
                </Label>
                <Input
                  id="notes"
                  type="text"
                  placeholder="Trip note"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="h-12 rounded-xl"
                />
              </div>
            )}
          </section>

          <DriverFormAlert message={formError} />

          <div className="space-y-2.5 pt-1">
            <Button
              type="submit"
              disabled={isSubmitting || !isRideValid}
              className="w-full h-14 text-base font-bold rounded-xl bg-navy hover:bg-navy-deep text-white gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" />
              {isSubmitting ? 'Saving…' : 'Save Ride'}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting || !isRideValid}
              onClick={() => void saveRide(true)}
              className="w-full h-12 text-sm font-bold rounded-xl border-navy/30 text-navy dark:text-gold hover:bg-navy/5 gap-2 disabled:opacity-50"
            >
              <Receipt className="h-4 w-4" />
              Save Ride &amp; Add Expense →
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
