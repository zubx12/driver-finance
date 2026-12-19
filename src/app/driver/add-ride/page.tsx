'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, CheckCircle2, Camera, Image as ImageIcon, Wallet, FileText, MapPin } from 'lucide-react';
import { db } from '@/lib/db/dexie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDriver } from '@/contexts/DriverContext';
import { useToast } from '@/components/ui/ToastProvider';

const QUICK_ROUTES = [
  'Jeddah → Makkah',
  'Makkah → Jeddah',
  'Airport → Makkah',
  'Makkah → Madinah',
  'City Trip',
] as const;

export default function AddRidePage() {
  const router = useRouter();
  const toast = useToast();
  const { driverId, vehicleId } = useDriver();

  const [revenueType, setRevenueType] = useState<'CASH' | 'VOUCHER'>('CASH');
  const [revenue, setRevenue] = useState('');
  const [route, setRoute] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // Voucher fields
  const [payerId, setPayerId] = useState('');
  const [addingPayer, setAddingPayer] = useState(false);
  const [newPayerName, setNewPayerName] = useState('');
  const [voucherReference, setVoucherReference] = useState('');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const payers = useLiveQuery(() => db.payers.toArray(), [], []);

  const handleImageCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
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

  const isFormValid =
    revenue.trim() !== '' &&
    !Number.isNaN(amountNum) &&
    amountNum > 0 &&
    hasVoucherPayer;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;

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
        route: route.trim() || undefined,
        notes: notes.trim() || undefined,
        evidenceImageBase64: imagePreview || undefined,
        driverId,
        vehicleId: vehicleId ?? undefined,
        syncStatus: 'pending' as const,
        createdAt: now,
      };

      await db.rides.add(ride);
      import('@/lib/sync/sync-engine').then(({ runSync }) => runSync()).catch(() => {});
      toast.success('Ride saved');
      router.push('/driver');
    } catch {
      toast.error('Could not save ride');
      setIsSubmitting(false);
    }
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
                onChange={(e) => setRevenue(e.target.value)}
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
            </section>
          )}

          {/* 5. Optional Note & Photo */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="notes" className="text-sm font-medium text-ink-soft">
                Note (Optional)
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

            <div>
              <Label className="text-sm font-medium text-ink-soft mb-2 block">
                Photo (Optional)
              </Label>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                ref={fileInputRef}
                onChange={handleImageCapture}
              />

              {!imagePreview ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 border-2 border-dashed border-line rounded-xl h-16 bg-canvas text-sm font-semibold text-navy dark:text-gold hover:border-navy/40 cursor-pointer"
                >
                  <Camera className="h-5 w-5" />
                  Tap to add photo
                </button>
              ) : (
                <div className="relative rounded-xl overflow-hidden border border-line">
                  <img src={imagePreview} alt="Ride photo" className="w-full h-40 object-cover" />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="absolute bottom-2 right-2 bg-white text-ink"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImageIcon className="h-4 w-4 mr-1.5" /> Change
                  </Button>
                </div>
              )}
            </div>
          </section>

          <Button
            type="submit"
            disabled={isSubmitting || !isFormValid}
            className="w-full h-14 text-base font-bold rounded-xl bg-navy hover:bg-navy-deep text-white gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            {isSubmitting ? 'Saving…' : 'Save Ride'}
          </Button>
        </form>
      </main>
    </div>
  );
}
