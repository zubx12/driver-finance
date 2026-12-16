'use client';

import { useEffect, useState } from 'react';
import { Plus, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  adminAddExpense,
  type ExpenseAllocation,
  type ExpensePaidBy,
} from '@/lib/data/expenses';
import { riyadhToday } from '@/lib/dates';
import { useToast } from '@/components/ui/ToastProvider';

interface DriverOption {
  id: string;
  name: string;
  driver_code?: string;
  vehicle_id?: string | null;
  status?: string;
}

interface VehicleOption {
  id: string;
  make: string;
  model: string;
  plate_number: string;
  drivers?: { id: string; name: string }[] | null;
}

const CATEGORIES = [
  'Fuel',
  'Maintenance',
  'Terkhees',
  'Mukhalfa',
  'Car Wash',
  'Shahria',
  'Other',
] as const;

export function AdminAddExpenseModal({
  defaultDriverId,
  defaultVehicleId,
  triggerLabel = 'Add Expense',
  onCreated,
}: {
  defaultDriverId?: string;
  defaultVehicleId?: string;
  triggerLabel?: string;
  onCreated: () => void;
}) {
  const today = riyadhToday();
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [listsLoaded, setListsLoaded] = useState(false);

  const [driverId, setDriverId] = useState(defaultDriverId ?? '');
  const [vehicleId, setVehicleId] = useState(defaultVehicleId ?? '');
  const [allocation, setAllocation] = useState<ExpenseAllocation>('Vehicle');
  const [paidBy, setPaidBy] = useState<ExpensePaidBy>('driver');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Card' | 'Transfer'>('Cash');
  const [category, setCategory] = useState<string>('Fuel');
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(today);
  const [description, setDescription] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || listsLoaded) return;
    let active = true;
    Promise.all([
      fetch('/api/admin/drivers-list-full?limit=200').then((r) => r.json()),
      fetch('/api/admin/vehicles-list-full').then((r) => r.json()),
    ])
      .then(([dJson, vJson]) => {
        if (!active) return;
        const dList: DriverOption[] = Array.isArray(dJson) ? dJson : dJson.data ?? [];
        const vList: VehicleOption[] = Array.isArray(vJson) ? vJson : vJson.data ?? [];
        setDrivers(dList.filter((d) => d.status !== 'Left'));
        setVehicles(vList);

        if (!defaultDriverId && defaultVehicleId) {
          const veh = vList.find((v) => v.id === defaultVehicleId);
          const assignedDriver = veh?.drivers?.[0]?.id;
          if (assignedDriver) setDriverId(assignedDriver);
        } else if (!defaultVehicleId && defaultDriverId) {
          const drv = dList.find((d) => d.id === defaultDriverId);
          if (drv?.vehicle_id) setVehicleId(drv.vehicle_id);
        }
        setListsLoaded(true);
      })
      .catch(() => {
        if (active) setError('Could not load drivers and vehicles.');
      });
    return () => {
      active = false;
    };
  }, [open, listsLoaded, defaultDriverId, defaultVehicleId]);

  const resetForm = () => {
    setDriverId(defaultDriverId ?? '');
    setVehicleId(defaultVehicleId ?? '');
    setAllocation('Vehicle');
    setPaidBy('driver');
    setPaymentMethod('Cash');
    setCategory('Fuel');
    setCustomCategory('');
    setAmount('');
    setExpenseDate(today);
    setDescription('');
    setReceiptFile(null);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setError(null);
      if (defaultDriverId) setDriverId(defaultDriverId);
      if (defaultVehicleId) setVehicleId(defaultVehicleId);
    }
  };

  const handleSubmit = async () => {
    const resolvedCategory = category === 'Other' ? customCategory.trim() || 'Other' : category;
    const numericAmount = Number(amount);

    if (!driverId) {
      setError('Select a driver.');
      return;
    }
    if (allocation === 'Vehicle' && !vehicleId) {
      setError('Select a vehicle for a vehicle expense.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }
    if (!expenseDate) {
      setError('Select the expense date.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await adminAddExpense({
        driverId,
        vehicleId: allocation === 'Vehicle' ? vehicleId : null,
        expenseDate,
        amount: numericAmount,
        category: resolvedCategory,
        paymentMethod,
        paidBy,
        allocation,
        description,
        receiptFile,
      });
      resetForm();
      setOpen(false);
      toast.success(`Expense (${resolvedCategory}) added`);
      onCreated();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not save expense.';
      setError(msg);
      toast.error(msg);
    }
    setSubmitting(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-navy text-white text-xs font-semibold hover:bg-navy-deep cursor-pointer">
        <Plus className="h-3.5 w-3.5" />
        {triggerLabel}
      </DialogTrigger>

      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-xl max-h-[88vh] flex flex-col overflow-hidden p-0">
        {/* Sticky Modal Header */}
        <div className="px-5 py-3.5 border-b border-line flex items-start justify-between gap-3 shrink-0 bg-surface">
          <div>
            <DialogTitle className="text-base font-bold text-ink">Add Expense</DialogTitle>
            <DialogDescription className="text-xs text-ink-soft mt-0.5">
              Record a driver-paid or office/company-paid expense.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close"
            className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-ink-soft hover:text-ink hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
          {error && (
            <div role="alert" className="p-2.5 rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-800 text-xs text-red-700 dark:text-red-400">
              {error}
            </div>
          )}

          {/* Who Paid? */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft block">
              Who Paid?
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['driver', 'Paid by Driver', 'Reduces cash owed'],
                  ['office', 'Paid by Office', 'Office desk/cash'],
                  ['company', 'Paid by Company', 'Company card/bank'],
                ] as [ExpensePaidBy, string, string][]
              ).map(([value, title, hint]) => {
                const active = paidBy === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setPaidBy(value);
                      if (value === 'driver') setPaymentMethod('Cash');
                      else if (value === 'company' && paymentMethod === 'Cash') setPaymentMethod('Transfer');
                    }}
                    className={`p-2.5 rounded-lg border text-left ${
                      active
                        ? 'bg-navy text-white border-navy'
                        : 'bg-surface text-ink border-line hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <p className="text-xs font-bold leading-tight">{title}</p>
                    <p className={`text-[10px] mt-0.5 leading-tight ${active ? 'text-white/80' : 'text-ink-soft'}`}>
                      {hint}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Allocation & Payment Method */}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-ink-soft">Charge To</span>
              <select
                value={allocation}
                onChange={(e) => setAllocation(e.target.value as ExpenseAllocation)}
                className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink"
              >
                <option value="Vehicle">Vehicle (net revenue)</option>
                <option value="Driver">Driver Only</option>
                <option value="Company">Company Cost</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-ink-soft">Payment Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'Cash' | 'Card' | 'Transfer')}
                className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink"
              >
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Transfer">Bank Transfer</option>
              </select>
            </label>
          </div>

          {/* Driver & Vehicle */}
          <div className={`grid gap-3 ${allocation === 'Vehicle' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-ink-soft">Driver</span>
              <select
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
                disabled={Boolean(defaultDriverId)}
                className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink disabled:opacity-75"
              >
                <option value="">Select driver…</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}{d.driver_code ? ` (${d.driver_code})` : ''}
                  </option>
                ))}
              </select>
            </label>

            {allocation === 'Vehicle' && (
              <label className="space-y-1 block">
                <span className="text-xs font-semibold text-ink-soft">Vehicle</span>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  disabled={Boolean(defaultVehicleId)}
                  className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink disabled:opacity-75"
                >
                  <option value="">Select vehicle…</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.make} {v.model} ({v.plate_number})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Category chips */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-ink-soft block">Category</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold border ${
                    category === c
                      ? 'bg-navy text-white border-navy'
                      : 'bg-surface text-ink-soft border-line hover:text-ink'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            {category === 'Other' && (
              <Input
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Enter category name (e.g. Toll, Insurance)"
                className="h-9 mt-1.5"
              />
            )}
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-ink-soft">Amount (SAR)</span>
              <Input
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="h-9 tabular-nums font-semibold"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-ink-soft">Expense Date</span>
              <Input
                type="date"
                value={expenseDate}
                max={today}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="h-9 tabular-nums"
              />
            </label>
          </div>

          {/* Description */}
          <label className="space-y-1 block">
            <span className="text-xs font-semibold text-ink-soft">Description / Remarks (optional)</span>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Annual Terkhees renewal / Diesel fill"
              className="h-9"
            />
          </label>

          {/* Optional Receipt Upload */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-soft">
                Receipt / Invoice Proof <span className="font-normal">(optional)</span>
              </span>
              {receiptFile && (
                <button
                  type="button"
                  onClick={() => setReceiptFile(null)}
                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Remove
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 bg-zinc-50/60 dark:bg-zinc-900/30">
              <Upload className="h-4 w-4 text-navy dark:text-gold shrink-0" />
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-ink-soft file:mr-3 file:py-1 file:px-2.5 file:rounded-md file:border file:border-line file:text-xs file:font-semibold file:bg-surface file:text-ink cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Sticky Modal Footer */}
        <div className="px-5 py-3 border-t border-line bg-zinc-50/70 dark:bg-zinc-900/50 flex items-center justify-end gap-2 shrink-0">
          <DialogClose className="h-9 px-3.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer">
            Cancel
          </DialogClose>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="h-9 px-4 bg-navy hover:bg-navy-deep text-white text-xs font-semibold"
          >
            {submitting ? 'Saving…' : 'Save Expense'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
