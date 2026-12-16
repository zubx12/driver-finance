'use client';
import { addDays, riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useDriver } from '@/contexts/DriverContext';
import { db } from '@/lib/db/dexie';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Camera, CheckCircle2, Image as ImageIcon, Wallet, CreditCard, Clock, FileText, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

const VEHICLE_CATEGORIES = ['Fuel', 'Parking', 'Toll', 'Car Wash', 'Maintenance', 'Oil Change', 'Tires', 'Repair', 'Spare Parts', 'Cleaning', 'Other Vehicle Expense'];
const DRIVER_CATEGORIES = ['Driver Meal', 'Driver Travel', 'Driver Accommodation', 'Driver Allowance', 'Other Driver Expense'];
const GENERAL_CATEGORIES = ['Other'];

export default function AddExpensePage() {
  const router = useRouter();
  const { driverId, vehicleId: driverVehicleId } = useDriver();

  // The server accepts entries dated today or up to 7 days back (Riyadh time).
  const todayRiyadh = riyadhToday();
  const earliestDate = addDays(todayRiyadh, -7);
  
  const [step, setStep] = useState<1 | 2>(1); // 1: Form, 2: Review

  // Form State
  const [date, setDate] = useState(todayRiyadh);
  const [time, setTime] = useState(new Date().toTimeString().substring(0, 5));
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Fuel');
  const [allocation, setAllocation] = useState<'Current Vehicle' | 'Driver' | 'Other / Company'>('Current Vehicle');
  const [description, setDescription] = useState('');
  const [paymentSource, setPaymentSource] = useState<'Cash' | 'Own Money' | 'Company Card' | 'Bank Transfer'>('Cash');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Derived State
  const amountNum = Number(amount) || 0;
  const isReceiptRequired = true; // AGENTS.md Rule #3: receipt is ALWAYS mandatory
  const isDescriptionRequired = category.startsWith('Other');
  
  const isValid = () => {
    if (amountNum <= 0) return false;
    if (date < earliestDate || date > todayRiyadh) return false;
    if (!category) return false;
    if (!paymentSource) return false;
    if (isDescriptionRequired && !description.trim()) return false;
    if (isReceiptRequired && !imagePreview) return false;
    return true;
  };

  const handleImageCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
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
        setFormError('Could not read the selected receipt photo. Please capture or choose a valid image.');
      };
      img.src = objectUrl;
    }
  };

  const handleNext = () => {
    if (amountNum <= 0) {
      setFormError('Enter a valid expense amount greater than 0.');
      return;
    }
    if (date < earliestDate || date > todayRiyadh) {
      setFormError('Expenses can only be logged for today or up to 7 days back.');
      return;
    }
    if (isDescriptionRequired && !description.trim()) {
      setFormError('Please add a brief description for this expense category.');
      return;
    }
    if (isReceiptRequired && !imagePreview) {
      setFormError('Receipt photo is mandatory. Expenses without a receipt photo cannot be saved or synced.');
      return;
    }
    setFormError(null);
    if (isValid()) setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid()) return;
    
    setIsSubmitting(true);
    
    const expense = {
      id: crypto.randomUUID(),
      date,
      time,
      amount: amountNum,
      category,
      allocation,
      vehicleId: allocation === 'Current Vehicle' ? (driverVehicleId ?? undefined) : undefined,
      paymentSource,
      description: description.trim() || undefined,
      receiptImageBase64: imagePreview || undefined,
      driverId,
      syncStatus: 'pending' as const,
      createdAt: Date.now(),
    };

    await db.expenses.add(expense);
    
    // Trigger immediate sync so the expense appears in admin panel right away
    import('@/lib/sync/sync-engine').then(({ runSync }) => runSync()).catch(() => {});
    
    setIsSubmitting(false);
    router.push('/driver/expenses');
  };

  return (
    <div className="flex flex-col min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <header className="flex items-center h-14 px-4 border-b bg-white dark:bg-zinc-950 dark:border-zinc-800 sticky top-0 z-10 shadow-sm">
        {step === 1 ? (
          <Link href="/driver/expenses" className="mr-4 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        ) : (
          <button onClick={() => setStep(1)} className="mr-4 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h1 className="font-bold text-lg tracking-tight">
          {step === 1 ? 'Log Expense' : 'Review Expense'}
        </h1>
      </header>

      <main className="flex-1 p-4 pb-32">
        {step === 1 ? (
          <div className="space-y-6">
            
            {/* AMOUNT & DATE */}
            <section className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <h2 className="font-semibold text-lg">Expense Details</h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-zinc-500 text-xs">Date</Label>
                  <Input type="date" value={date} min={earliestDate} max={todayRiyadh} onChange={e => setDate(e.target.value)} className="rounded-xl border-zinc-300 dark:border-zinc-700" />
                </div>
                <div className="space-y-2">
                  <Label className="text-zinc-500 text-xs">Time</Label>
                  <Input type="time" value={time} onChange={e => setTime(e.target.value)} className="rounded-xl border-zinc-300 dark:border-zinc-700" />
                </div>
              </div>
              
              <div className="space-y-2 pt-2">
                <Label className="text-zinc-500 text-xs">Amount (SAR) *</Label>
                <div className="relative">
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="text-3xl h-16 pl-4 font-bold rounded-xl border-zinc-300 dark:border-zinc-700 focus-visible:ring-navy"
                  />
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-400 font-medium">SAR</div>
                </div>
              </div>
            </section>

            {/* CATEGORY & ALLOCATION */}
            <section className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-500 text-xs">Category *</Label>
                <select
                  value={category}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCategory(val);
                    if (DRIVER_CATEGORIES.includes(val)) setAllocation('Driver');
                    else if (VEHICLE_CATEGORIES.includes(val)) setAllocation('Current Vehicle');
                  }}
                  className="flex h-12 w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-navy dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <optgroup label="Vehicle">
                    {VEHICLE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </optgroup>
                  <optgroup label="Driver">
                    {DRIVER_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </optgroup>
                  <optgroup label="General">
                    {GENERAL_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </optgroup>
                </select>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-500 text-xs flex justify-between">
                  Description / Notes
                  {isDescriptionRequired && <span className="text-rose-500 font-medium">Required</span>}
                </Label>
                <Input
                  type="text"
                  placeholder={isDescriptionRequired ? "What is this expense for?" : "Optional details"}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={`h-12 rounded-xl ${isDescriptionRequired && !description.trim() ? 'border-rose-300 dark:border-rose-800' : 'border-zinc-300 dark:border-zinc-700'}`}
                />
              </div>

              <div className="space-y-2 pt-2 border-t dark:border-zinc-800">
                <Label className="text-zinc-500 text-xs">Expense Belongs To</Label>
                <div className="grid grid-cols-3 gap-2">
                  {['Current Vehicle', 'Driver', 'Other / Company'].map(opt => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAllocation(opt as any)}
                      className={`text-xs p-2 rounded-lg border text-center font-medium transition-all ${
                        allocation === opt 
                        ? 'border-navy bg-slate-50 text-navy dark:bg-slate-800 dark:text-gold' 
                        : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {opt.split(' / ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* PAYMENT SOURCE */}
            <section className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-500 text-xs">Who Paid? *</Label>
                <select
                  value={paymentSource}
                  onChange={(e) => setPaymentSource(e.target.value as typeof paymentSource)}
                  className="flex h-12 w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-navy dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="Cash">Cash in hand (from rides)</option>
                  <option value="Own Money">My own money / card (office repays)</option>
                  <option value="Company Card">Company card</option>
                  <option value="Bank Transfer">Company bank transfer</option>
                </select>
              </div>
              
              {paymentSource === 'Cash' ? (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-xl border border-rose-100 dark:border-rose-900 flex items-center gap-3">
                  <Wallet className="text-rose-500 w-5 h-5 shrink-0" />
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                    This will reduce your Expected Cash in Hand balance by {formatSar(amountNum)}.
                  </p>
                </div>
              ) : paymentSource === 'Own Money' ? (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl border border-emerald-100 dark:border-emerald-900 flex items-center gap-3">
                  <Wallet className="text-emerald-600 w-5 h-5 shrink-0" />
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                    The office owes you {formatSar(amountNum)}. It is repaid in your monthly settlement.
                  </p>
                </div>
              ) : (
                <div className="p-3 bg-zinc-100 dark:bg-zinc-800/50 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
                  <CreditCard className="text-zinc-500 w-5 h-5 shrink-0" />
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 font-medium">
                    Paid by the company. Your Cash in Hand balance will remain unchanged.
                  </p>
                </div>
              )}
            </section>

            {/* RECEIPT */}
            <section className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-500 text-xs flex justify-between items-center">
                  Receipt Photo
                  <span className="text-xs font-semibold text-rose-500 uppercase tracking-wider bg-rose-50 dark:bg-rose-500/10 px-2 py-1 rounded">Required *</span>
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
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl h-32 cursor-pointer ${
                      isReceiptRequired && !imagePreview ? 'border-red-300 bg-red-50 dark:border-red-900/50 dark:bg-red-950/20 text-danger dark:text-red-400' : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50 text-navy dark:text-gold'
                    }`}
                  >
                    <Camera className="h-8 w-8 mb-2" strokeWidth={1.75} />
                    <span className="text-sm font-medium">Tap to upload receipt</span>
                  </div>
                ) : (
                  <div className="relative rounded-xl overflow-hidden border dark:border-zinc-800">
                    <img src={imagePreview} alt="Receipt preview" className="w-full h-48 object-cover" />
                    <Button 
                      type="button" 
                      variant="secondary" 
                      size="sm"
                      className="absolute bottom-2 right-2 shadow-md bg-white/90 text-zinc-900 hover:bg-white"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImageIcon className="h-4 w-4 mr-2" /> Replace
                    </Button>
                  </div>
                )}
                {isReceiptRequired && !imagePreview && (
                  <p className="text-xs text-danger dark:text-red-400 font-medium">
                    Receipt photo is mandatory — expenses without a receipt cannot be submitted.
                  </p>
                )}
              </div>
            </section>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-danger dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
              >
                <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.75} />
                <span>{formError}</span>
              </div>
            )}

            <div className="fixed bottom-16 left-0 right-0 p-4 bg-white/95 dark:bg-zinc-950/95 border-t dark:border-zinc-800 z-40">
              <Button 
                type="button"
                onClick={handleNext}
                className={`w-full h-14 text-lg rounded-xl text-white shadow-sm ${
                  isValid()
                    ? 'bg-navy hover:bg-navy-deep'
                    : 'bg-slate-400 hover:bg-slate-500'
                }`}
              >
                Review Expense
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* STEP 2: SUMMARY */}
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="bg-zinc-50 dark:bg-zinc-900/50 p-4 border-b dark:border-zinc-800 text-center">
                <p className="text-sm text-zinc-500 font-medium mb-1">EXPENSE SUMMARY</p>
                <div className="text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  {formatSar(amountNum)}
                </div>
              </div>
              
              <div className="p-5 space-y-4 text-sm divide-y dark:divide-zinc-800">
                <div className="flex justify-between pb-4">
                  <span className="text-zinc-500">Date & Time</span>
                  <span className="font-semibold text-right">{date}<br/><span className="text-zinc-400 font-normal">{time}</span></span>
                </div>
                
                <div className="flex justify-between py-4">
                  <span className="text-zinc-500">Category</span>
                  <span className="font-semibold">{category}</span>
                </div>

                {description && (
                  <div className="flex justify-between py-4">
                    <span className="text-zinc-500">Description</span>
                    <span className="font-medium text-right max-w-[60%]">{description}</span>
                  </div>
                )}
                
                <div className="flex justify-between py-4">
                  <span className="text-zinc-500">Belongs To</span>
                  <span className="font-semibold">{allocation}</span>
                </div>
                
                <div className="flex justify-between py-4">
                  <span className="text-zinc-500">Payment Source</span>
                  <span className="font-semibold">{paymentSource}</span>
                </div>

                <div className="flex justify-between pt-4 pb-2">
                  <span className="text-zinc-500 font-semibold">Cash Impact</span>
                  <span className={`font-bold ${paymentSource === 'Cash' ? 'text-rose-600' : 'text-zinc-500'}`}>
                    {paymentSource === 'Cash' ? `−${formatSar(amountNum)}` : 'SAR 0'}
                  </span>
                </div>
              </div>
            </div>

            {imagePreview && (
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden p-4">
                <Label className="text-zinc-500 text-xs mb-2 block">Attached Receipt</Label>
                <img src={imagePreview} className="w-full h-32 object-cover rounded-lg border dark:border-zinc-800" />
              </div>
            )}

            <div className="fixed bottom-16 left-0 right-0 p-4 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md border-t dark:border-zinc-800 space-y-3 z-40">
              <Button 
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="w-full h-14 text-lg rounded-xl bg-navy hover:bg-navy-deep text-white shadow-sm gap-2 disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                Confirm Expense
              </Button>
              <Button 
                onClick={() => setStep(1)}
                variant="ghost"
                className="w-full h-12 text-zinc-500"
              >
                Go Back
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
