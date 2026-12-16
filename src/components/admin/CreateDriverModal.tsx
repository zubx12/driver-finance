'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Copy, KeyRound, Percent, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';

export interface CreatedDriverResult {
  id: string;
  name: string;
  username: string;
  driverCode: string;
  paySetup?: {
    driverPayType: 'commission' | 'fixed_salary';
    driverCommission: string;
    driverSalary: string;
    driverBonus: string;
  };
}

function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  for (let i = 0; i < 3; i++) out += digits[Math.floor(Math.random() * digits.length)];
  return out;
}

export function CreateDriverModal({
  vehicleId,
  vehicleLabel,
  defaultPayType = 'commission',
  defaultCommission = '35.0',
  defaultSalary = '4000.00',
  defaultBonus = '0',
  onCreated,
}: {
  vehicleId: string;
  vehicleLabel: string;
  defaultPayType?: 'commission' | 'fixed_salary';
  defaultCommission?: string;
  defaultSalary?: string;
  defaultBonus?: string;
  onCreated: (driver: CreatedDriverResult) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [iqamaNumber, setIqamaNumber] = useState('');
  const [iqamaExpiry, setIqamaExpiry] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [payType, setPayType] = useState<'commission' | 'fixed_salary'>(defaultPayType);
  const [commission, setCommission] = useState(defaultCommission);
  const [salary, setSalary] = useState(defaultSalary);
  const [bonus, setBonus] = useState(defaultBonus);
  const [agreementNotes, setAgreementNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [createdInfo, setCreatedInfo] = useState<{
    driver: CreatedDriverResult;
    password: string;
    copied: boolean;
  } | null>(null);

  const openModal = () => {
    setName('');
    setIqamaNumber('');
    setIqamaExpiry('');
    setPhone('');
    setUsername('');
    setPassword(generatePassword());
    setPayType(defaultPayType);
    setCommission(defaultCommission);
    setSalary(defaultSalary);
    setBonus(defaultBonus);
    setAgreementNotes('');
    setError(null);
    setCreatedInfo(null);
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmedName = name.trim();
    const trimmedIqama = iqamaNumber.trim();
    const trimmedPhone = phone.trim();
    const trimmedUser = username.trim().toLowerCase().replace(/\s+/g, '_');

    if (!trimmedName || !trimmedIqama || !trimmedPhone || !trimmedUser || !password) {
      setError('Full Name, Iqama ID, Phone Number, Username, and Password are required.');
      return;
    }
    if (!/^\d{10}$/.test(trimmedIqama)) {
      setError('Iqama ID must be a 10-digit number.');
      return;
    }
    if (password.length < 8 || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include at least one number.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const paySetup = {
        driverPayType: payType,
        driverCommission: commission,
        driverSalary: salary,
        driverBonus: bonus,
      };
      const res = await fetch('/api/admin/create-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          iqamaNumber: trimmedIqama,
          iqamaExpiry: iqamaExpiry || null,
          phone: trimmedPhone,
          username: trimmedUser,
          password,
          status: 'Active',
          vehicleId,
          agreementNotes: agreementNotes.trim() || null,
          paySetup,
        }),
      });
      if (!res.ok) {
        const msg = await readApiError(res, 'Could not create driver.');
        throw new Error(msg);
      }
      const data = await res.json();

      const result: CreatedDriverResult = {
        id: data.driverId,
        name: trimmedName,
        username: data.username || trimmedUser,
        driverCode: data.driverCode || '',
        paySetup,
      };
      setCreatedInfo({ driver: result, password, copied: false });
      toast.success(`Driver ${trimmedName} created & assigned to ${vehicleLabel}`);
      onCreated(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create driver.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const copyCredentials = async () => {
    if (!createdInfo) return;
    await navigator.clipboard.writeText(
      `Driver App Login\nUsername: ${createdInfo.driver.username}\nPassword: ${createdInfo.password}`
    );
    setCreatedInfo((prev) => (prev ? { ...prev, copied: true } : prev));
    toast.success('Login credentials copied to clipboard');
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={openModal}
        className="h-9 rounded-lg gap-1.5 text-xs font-semibold border-navy/30 text-navy dark:text-gold hover:bg-navy/5 shrink-0"
      >
        <UserPlus className="h-3.5 w-3.5" />
        Add New Driver
      </Button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-driver-modal-title"
          >
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-xl overflow-hidden my-4">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div>
                <h2 id="create-driver-modal-title" className="text-base font-bold text-ink">
                  Create &amp; Assign New Driver
                </h2>
                <p className="text-xs text-ink-soft">
                  For {vehicleLabel} · Agreement will appear on driver&apos;s first login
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

            {createdInfo ? (
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-ink">
                      {createdInfo.driver.name} created &amp; assigned
                    </p>
                    <p className="text-xs text-ink-soft">
                      {createdInfo.driver.driverCode ? `${createdInfo.driver.driverCode} · ` : ''}
                      Pay terms and first-login agreement are active.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-zinc-50 dark:bg-zinc-900/40 p-4 space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                      Driver Login Credentials
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={copyCredentials}
                      className="h-7 gap-1 text-xs"
                    >
                      <Copy className="h-3 w-3" />
                      {createdInfo.copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  <p>
                    <span className="text-xs text-ink-soft">Username: </span>
                    <strong className="font-mono">{createdInfo.driver.username}</strong>
                  </p>
                  <p>
                    <span className="text-xs text-ink-soft">Password: </span>
                    <strong className="font-mono">{createdInfo.password}</strong>
                  </p>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="h-9 rounded-lg bg-navy hover:bg-navy-light text-white text-xs font-semibold"
                  >
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col max-h-[82vh]">
                <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {/* Identity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-ink-soft">Full Name *</span>
                    <Input
                      required
                      value={name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setName(val);
                      }}
                      placeholder="Driver name"
                      className="h-9"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Iqama ID (10 digits) *</span>
                    <Input
                      required
                      maxLength={10}
                      inputMode="numeric"
                      value={iqamaNumber}
                      onChange={(e) => setIqamaNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10-digit ID"
                      className="h-9 font-mono"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Phone Number *</span>
                    <Input
                      required
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="05XXXXXXXX"
                      className="h-9"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">
                      Iqama Expiry <span className="font-normal">(optional)</span>
                    </span>
                    <Input
                      type="date"
                      value={iqamaExpiry}
                      onChange={(e) => setIqamaExpiry(e.target.value)}
                      className="h-9"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Login Username *</span>
                    <Input
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="username"
                      className="h-9"
                    />
                  </label>
                </div>

                {/* Password */}
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-ink-soft block">
                    Initial Password * <span className="font-normal">(min 8 chars + 1 number)</span>
                  </span>
                  <div className="flex gap-2">
                    <Input
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-9 font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPassword(generatePassword())}
                      className="h-9 gap-1 text-xs shrink-0"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Generate
                    </Button>
                  </div>
                </div>

                {/* Pay & Settlement Terms */}
                <div className="pt-3 border-t border-line space-y-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-ink-soft block">
                    Pay &amp; Settlement Agreement
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPayType('commission')}
                      className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        payType === 'commission'
                          ? 'bg-navy text-white border-navy'
                          : 'border-line bg-surface text-ink'
                      }`}
                    >
                      <Percent className="h-3.5 w-3.5" />
                      Commission
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayType('fixed_salary')}
                      className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        payType === 'fixed_salary'
                          ? 'bg-navy text-white border-navy'
                          : 'border-line bg-surface text-ink'
                      }`}
                    >
                      SAR Fixed Salary
                    </button>
                  </div>

                  {payType === 'commission' ? (
                    <label className="block space-y-1 max-w-[200px]">
                      <span className="text-xs font-semibold text-ink-soft">Commission %</span>
                      <Input
                        type="number"
                        step="0.1"
                        min="1"
                        max="100"
                        required
                        value={commission}
                        onChange={(e) => setCommission(e.target.value)}
                        className="h-9"
                      />
                    </label>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-ink-soft">Monthly Salary (SAR)</span>
                        <Input
                          type="number"
                          step="100"
                          min="0"
                          required
                          value={salary}
                          onChange={(e) => setSalary(e.target.value)}
                          className="h-9"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-ink-soft">Bonus % (optional)</span>
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          max="50"
                          value={bonus}
                          onChange={(e) => setBonus(e.target.value)}
                          className="h-9"
                        />
                      </label>
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">
                      Agreement / Settlement Notes <span className="font-normal">(shown on first login)</span>
                    </span>
                    <textarea
                      rows={2}
                      value={agreementNotes}
                      onChange={(e) => setAgreementNotes(e.target.value)}
                      placeholder="Optional agreement notes"
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-slate-400/75 dark:placeholder:text-slate-500/80 focus:outline-none focus:ring-2 focus:ring-navy/20"
                    />
                  </label>
                </div>

                </div>

                <div className="px-5 py-3 border-t border-line bg-surface shrink-0 space-y-2.5">
                  {error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300 font-medium"
                    >
                      {error}
                    </p>
                  )}

                  <div className="flex justify-end gap-2">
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
                      {saving ? 'Creating…' : 'Create & Assign Driver'}
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
