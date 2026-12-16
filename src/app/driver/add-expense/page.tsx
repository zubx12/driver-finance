'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Fuel,
  Sparkles,
  Wrench,
  Utensils,
  ParkingCircle,
  MoreHorizontal,
  Wallet,
  CreditCard,
  UserCheck,
  Calendar,
  ShieldAlert,
} from 'lucide-react';
import { addDays, riyadhToday } from '@/lib/dates';
import { useDriver } from '@/contexts/DriverContext';
import { db } from '@/lib/db/dexie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/ToastProvider';

type QuickCategory = {
  id: string;
  label: string;
  category: string;
  allocation: 'Current Vehicle' | 'Driver' | 'Other / Company';
  icon: typeof Fuel;
};

const QUICK_CATEGORIES: QuickCategory[] = [
  { id: 'fuel', label: 'Fuel', category: 'Fuel', allocation: 'Current Vehicle', icon: Fuel },
  { id: 'wash', label: 'Car Wash', category: 'Car Wash', allocation: 'Current Vehicle', icon: Sparkles },
  { id: 'repair', label: 'Repair', category: 'Maintenance', allocation: 'Current Vehicle', icon: Wrench },
  { id: 'parking', label: 'Parking', category: 'Parking', allocation: 'Current Vehicle', icon: ParkingCircle },
  { id: 'food', label: 'Food', category: 'Driver Meal', allocation: 'Driver', icon: Utensils },
  { id: 'other', label: 'Other', category: 'Other Vehicle Expense', allocation: 'Current Vehicle', icon: MoreHorizontal },
];

type PayOption = {
  value: 'Cash' | 'Own Money' | 'Company Card';
  label: string;
  sub: string;
  icon: typeof Wallet;
};

const PAY_OPTIONS: PayOption[] = [
  { value: 'Cash', label: 'Cash', sub: 'Ride cash', icon: Wallet },
  { value: 'Own Money', label: 'My Money', sub: 'Office repays', icon: UserCheck },
  { value: 'Company Card', label: 'Company', sub: 'Company card', icon: CreditCard },
];

export default function AddExpensePage() {
  const router = useRouter();
  const toast = useToast();
  const { driverId, vehicleId: driverVehicleId } = useDriver();

  const todayRiyadh = riyadhToday();
  const earliestDate = addDays(todayRiyadh, -7);

  const [amount, setAmount] = useState('');
  const [selectedChip, setSelectedChip] = useState<string>('fuel');
  const [category, setCategory] = useState('Fuel');
  const [allocation, setAllocation] = useState<'Current Vehicle' | 'Driver' | 'Other / Company'>('Current Vehicle');
  const [paymentSource, setPaymentSource] = useState<'Cash' | 'Own Money' | 'Company Card'>('Cash');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayRiyadh);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const amountNum = Number(amount) || 0;
  const isOther = selectedChip === 'other';

  const selectCategoryChip = (item: QuickCategory) => {
    setSelectedChip(item.id);
    setCategory(item.category);
    setAllocation(item.allocation);
    setFormError(null);
  };

  const handleImageCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX_WIDTH = 1200;
      const scale = Math.min(1, MAX_WIDTH / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const compressed = canvas.toDataURL('image/jpeg', 0.8);
      setImagePreview(compressed);
      URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setFormError('Could not read photo. Please take another photo.');
    };
    img.src = objectUrl;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (amountNum <= 0) {
      setFormError('Enter an amount.');
      return;
    }
    if (isOther && !description.trim()) {
      setFormError('Write what you bought.');
      return;
    }
    if (!imagePreview) {
      setFormError('Take a receipt photo first.');
      return;
    }
    if (date < earliestDate || date > todayRiyadh) {
      setFormError('Date must be within the last 7 days.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const nowTime = new Date().toTimeString().substring(0, 5);
      const expense = {
        id: crypto.randomUUID(),
        date,
        time: nowTime,
        amount: amountNum,
        category,
        allocation,
        vehicleId: allocation === 'Current Vehicle' ? (driverVehicleId ?? undefined) : undefined,
        paymentSource,
        description: description.trim() || undefined,
        receiptImageBase64: imagePreview,
        driverId,
        syncStatus: 'pending' as const,
        createdAt: Date.now(),
      };

      await db.expenses.add(expense);
      import('@/lib/sync/sync-engine').then(({ runSync }) => runSync()).catch(() => {});
      toast.success('Expense saved');
      router.push('/driver');
    } catch {
      toast.error('Could not save expense');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-canvas dark:bg-zinc-950">
      <header className="flex items-center h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950 sticky top-0 z-10">
        <Link href="/driver" className="mr-3 p-1 text-ink-soft hover:text-ink">
          <ArrowLeft className="h-6 w-6" />
        </Link>
        <h1 className="font-bold text-lg text-ink">Add Expense</h1>
      </header>

      <main className="flex-1 p-4 pb-28">
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Amount */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2">
            <Label htmlFor="expense-amount" className="text-sm font-semibold text-ink">
              Amount *
            </Label>
            <div className="relative">
              <Input
                id="expense-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0"
                required
                autoFocus
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setFormError(null);
                }}
                className="text-3xl h-16 pl-4 pr-14 font-bold rounded-xl tabular-nums"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-soft">
                SAR
              </span>
            </div>
          </section>

          {/* 2. What is it for? */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-3">
            <Label className="text-sm font-semibold text-ink block">What for? *</Label>
            <div className="grid grid-cols-3 gap-2.5">
              {QUICK_CATEGORIES.map((item) => {
                const Icon = item.icon;
                const active = selectedChip === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectCategoryChip(item)}
                    className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-xl border-2 text-xs font-bold cursor-pointer ${
                      active
                        ? 'border-navy bg-navy text-white'
                        : 'border-line bg-canvas text-ink hover:border-navy/40'
                    }`}
                  >
                    <Icon className={`h-6 w-6 ${active ? 'text-gold' : 'text-navy dark:text-gold'}`} strokeWidth={1.75} />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {isOther && (
              <div className="space-y-2 pt-2 border-t border-line">
                <Label className="text-xs font-medium text-ink-soft block">For who?</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { label: 'Car', alloc: 'Current Vehicle', cat: 'Other Vehicle Expense' },
                      { label: 'Me', alloc: 'Driver', cat: 'Other Driver Expense' },
                      { label: 'Company', alloc: 'Other / Company', cat: 'Other' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.alloc}
                      type="button"
                      onClick={() => {
                        setAllocation(opt.alloc);
                        setCategory(opt.cat);
                      }}
                      className={`h-10 rounded-lg border text-xs font-bold cursor-pointer ${
                        allocation === opt.alloc
                          ? 'border-navy bg-navy text-white'
                          : 'border-line bg-surface text-ink-soft'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 3. Receipt Photo (Required) */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold text-ink">Receipt Photo *</Label>
              <span className="text-xs font-bold text-danger">Required</span>
            </div>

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
                className="w-full flex flex-col items-center justify-center gap-2 border-2 border-dashed border-danger/40 bg-danger/5 text-danger rounded-xl h-32 cursor-pointer hover:bg-danger/10"
              >
                <Camera className="h-9 w-9" strokeWidth={1.75} />
                <span className="text-sm font-bold">Tap to Take Receipt Photo</span>
              </button>
            ) : (
              <div className="relative rounded-xl overflow-hidden border border-line">
                <img src={imagePreview} alt="Receipt preview" className="w-full h-44 object-cover" />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="absolute bottom-2 right-2 bg-white text-ink shadow-md"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon className="h-4 w-4 mr-1.5" /> Retake
                </Button>
              </div>
            )}
          </section>

          {/* 4. Paid With */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-2.5">
            <Label className="text-sm font-semibold text-ink block">Paid With *</Label>
            <div className="grid grid-cols-3 gap-2">
              {PAY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = paymentSource === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPaymentSource(opt.value)}
                    className={`flex flex-col items-center justify-center gap-1 py-3 px-2 rounded-xl border-2 text-center cursor-pointer ${
                      active
                        ? 'border-navy bg-navy text-white'
                        : 'border-line bg-canvas text-ink hover:border-navy/40'
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${active ? 'text-gold' : 'text-navy dark:text-gold'}`} strokeWidth={1.75} />
                    <span className="text-xs font-bold leading-tight">{opt.label}</span>
                    <span className={`text-[10px] leading-tight ${active ? 'text-white/80' : 'text-ink-soft'}`}>
                      {opt.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. Note + Date (compact) */}
          <section className="bg-surface dark:bg-zinc-900 rounded-2xl p-4 border border-line space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="expense-note" className="text-sm font-medium text-ink-soft">
                {isOther ? 'What did you buy? *' : 'Note (Optional)'}
              </Label>
              <Input
                id="expense-note"
                type="text"
                placeholder={isOther ? 'e.g. Tire puncture' : 'Optional note'}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setFormError(null);
                }}
                className="h-12 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-line">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft">
                <Calendar className="h-4 w-4" />
                Date: <strong className="text-ink">{date === todayRiyadh ? 'Today' : date}</strong>
              </span>
              <button
                type="button"
                onClick={() => setShowDatePicker((v) => !v)}
                className="text-xs font-semibold text-navy dark:text-gold cursor-pointer"
              >
                {showDatePicker ? 'Done' : 'Change'}
              </button>
            </div>

            {showDatePicker && (
              <Input
                type="date"
                value={date}
                min={earliestDate}
                max={todayRiyadh}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 rounded-xl"
              />
            )}
          </section>

          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-xl border border-danger/30 bg-danger/10 p-3.5 text-sm font-semibold text-danger"
            >
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-14 text-base font-bold rounded-xl bg-navy hover:bg-navy-deep text-white gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            {isSubmitting ? 'Saving…' : 'Save Expense'}
          </Button>
        </form>
      </main>
    </div>
  );
}
