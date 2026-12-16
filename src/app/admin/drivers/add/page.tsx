'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { ChevronLeft, Key, User, AtSign, CheckCircle, Copy, Car, Plus, X } from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';

interface Vehicle { id: string; make: string; model: string; plate_number: string; }

export default function AddDriverPage() {
  const toast = useToast();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [iqamaNumber, setIqamaNumber] = useState('');
  const [iqamaExpiry, setIqamaExpiry] = useState('');
  const [phone, setPhone] = useState('');
  const [agreementNotes, setAgreementNotes] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState(true);
  const [vehicleId, setVehicleId] = useState('');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline vehicle creation state
  const [showNewVehicle, setShowNewVehicle] = useState(false);
  const [newVehicleMake, setNewVehicleMake] = useState('');
  const [newVehicleModel, setNewVehicleModel] = useState('');
  const [newVehicleYear, setNewVehicleYear] = useState(new Date().getFullYear().toString());
  const [newVehiclePlate, setNewVehiclePlate] = useState('');
  const [isCreatingVehicle, setIsCreatingVehicle] = useState(false);
  const [vehicleError, setVehicleError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/vehicles-list')
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) setVehicles(d); })
      .catch(() => {});
  }, []);

  const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, '_');
  // The actual login username strips any @domain the admin may have typed
  const loginUsername = cleanUsername.includes('@') ? cleanUsername.split('@')[0] : cleanUsername;
  const iqamaOk = !iqamaNumber.trim() || /^\d{10}$/.test(iqamaNumber.trim());
  const isValid =
    name.trim().length > 0 &&
    cleanUsername.length >= 3 &&
    password.length >= 8 &&
    /\d/.test(password) &&
    iqamaOk;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/create-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          username: cleanUsername,
          iqamaNumber: iqamaNumber.trim() || null,
          iqamaExpiry: iqamaExpiry || null,
          phone: phone.trim() || null,
          agreementNotes: agreementNotes.trim() || null,
          password,
          status: status ? 'Active' : 'Inactive',
          vehicleId: vehicleId || null,
        }),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Failed to create driver'));
      toast.success(`Driver ${name.trim()} created`);
      setIsSuccess(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create driver';
      setError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateVehicle = async () => {
    if (!newVehicleMake.trim() || !newVehicleModel.trim() || !newVehicleYear.trim() || !newVehiclePlate.trim()) {
      setVehicleError('All vehicle fields are required.');
      return;
    }
    setIsCreatingVehicle(true);
    setVehicleError(null);
    try {
      const res = await fetch('/api/admin/create-vehicle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          make: newVehicleMake.trim(),
          model: newVehicleModel.trim(),
          year: newVehicleYear.trim(),
          plate_number: newVehiclePlate.trim().toUpperCase(),
        }),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Failed to create vehicle'));
      const data = await res.json();
      toast.success(`Vehicle ${newVehicleMake.trim()} ${newVehicleModel.trim()} created`);
      const newVehicle: Vehicle = {
        id: data.vehicleId,
        make: newVehicleMake.trim(),
        model: newVehicleModel.trim(),
        plate_number: newVehiclePlate.trim().toUpperCase(),
      };
      setVehicles(prev => [...prev, newVehicle]);
      setVehicleId(data.vehicleId);
      setShowNewVehicle(false);
      setNewVehicleMake('');
      setNewVehicleModel('');
      setNewVehicleYear(new Date().getFullYear().toString());
      setNewVehiclePlate('');
    } catch (err: unknown) {
      setVehicleError(err instanceof Error ? err.message : 'Failed to create vehicle');
    } finally {
      setIsCreatingVehicle(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(`Username: ${loginUsername}\nPassword: ${password}`);
    toast.success('Credentials copied to clipboard');
  };

  const selectedVehicle = vehicles.find(v => v.id === vehicleId);

  // ── Success Screen ─────────────────────────────────────────────────────────
  if (isSuccess) {
    return (
      <div className="max-w-xl mx-auto mt-12">
        <div className="bg-paper-raised border border-line rounded-xl p-8 shadow-sm text-center">
          <div className="mx-auto w-14 h-14 bg-navy/10 rounded-full flex items-center justify-center mb-6">
            <CheckCircle className="h-7 w-7 text-navy dark:text-gold" strokeWidth={1.75} />
          </div>
          <h2 className="text-2xl font-bold text-ink mb-2">Driver Account Created</h2>
          <p className="text-ink-soft mb-8">
            The account for <strong className="text-ink">{name}</strong> is active.
            Share these credentials so they can log in to the Driver App.
          </p>

          <div className="bg-paper border border-line rounded-lg p-6 text-left relative">
            <button onClick={handleCopy} className="absolute top-4 right-4 p-2 text-ink-soft hover:text-ink hover:bg-line/50 rounded-md transition-colors" title="Copy">
              <Copy className="h-4 w-4" />
            </button>
            <div className="space-y-4 text-sm">
              <div>
                <span className="text-ink-soft text-xs uppercase tracking-wider block mb-1">Username</span>
                <span className="text-ink font-semibold text-lg">{loginUsername}</span>
              </div>
              <div>
                <span className="text-ink-soft text-xs uppercase tracking-wider block mb-1">Password</span>
                <span className="text-ink font-semibold text-lg">{password}</span>
              </div>
              {selectedVehicle && (
                <div>
                  <span className="text-ink-soft text-xs uppercase tracking-wider block mb-1">Assigned Vehicle</span>
                  <span className="text-ink font-semibold">{selectedVehicle.make} {selectedVehicle.model} — {selectedVehicle.plate_number}</span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-line flex gap-4">
            <Link href="/admin/drivers" className="flex-1">
              <button className="w-full h-11 bg-paper hover:bg-line/50 text-ink font-medium rounded-lg border border-line transition-colors">
                Back to Drivers
              </button>
            </Link>
            <button
              onClick={() => {
                setName('');
                setUsername('');
                setIqamaNumber('');
                setIqamaExpiry('');
                setPhone('');
                setAgreementNotes('');
                setPassword('');
                setVehicleId('');
                setShowPassword(false);
                setIsSuccess(false);
              }}
              className="flex-1 h-11 bg-ink hover:bg-ink-soft text-paper-raised font-medium rounded-lg transition-colors"
            >
              Add Another Driver
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Form ───────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-2xl mx-auto space-y-8">
      <div className="flex items-center gap-4">
        <Link href="/admin/drivers">
          <button className="h-9 w-9 flex items-center justify-center rounded-lg border border-line text-ink hover:bg-paper transition-colors">
            <ChevronLeft className="h-4 w-4" />
          </button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold text-ink">Add Driver</h1>
          <p className="text-ink-soft">Create a new driver account and generate credentials.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-paper-raised border border-line rounded-xl shadow-sm overflow-hidden">
        <div className="p-6 space-y-6">

          {/* Personal Information */}
          <div className="space-y-4">
            <h3 className="text-lg font-bold text-ink">Personal Information</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Full Name</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft" />
                  <input
                    type="text" value={name} onChange={(e) => setName(e.target.value)} required
                    className="w-full h-11 pl-10 pr-4 bg-paper border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                    placeholder="e.g. Ahmed Al-Farsi"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Username (Login ID)</label>
                <div className="relative">
                  <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft" />
                  <input
                    type="text" value={username} onChange={(e) => setUsername(e.target.value)}
                    required autoComplete="username"
                    className="w-full h-11 pl-10 pr-4 bg-paper border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                    placeholder="e.g. ahmed_driver"
                  />
                </div>
                {cleanUsername && <p className="text-xs text-ink-soft">Login ID: @{loginUsername}</p>}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Iqama ID (10 digits)</label>
                <input
                  type="text"
                  maxLength={10}
                  inputMode="numeric"
                  value={iqamaNumber}
                  onChange={(e) => setIqamaNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full h-11 px-4 bg-paper border border-line rounded-lg text-ink font-mono placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-ink/20"
                  placeholder="10-digit ID"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-11 px-4 bg-paper border border-line rounded-lg text-ink placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-ink/20"
                  placeholder="05XXXXXXXX"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Iqama Expiry <span className="text-ink-soft font-normal">(optional)</span></label>
                <input
                  type="date"
                  value={iqamaExpiry}
                  onChange={(e) => setIqamaExpiry(e.target.value)}
                  className="w-full h-11 px-4 bg-paper border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Agreement Notes <span className="text-ink-soft font-normal">(optional)</span></label>
                <input
                  type="text"
                  value={agreementNotes}
                  onChange={(e) => setAgreementNotes(e.target.value)}
                  className="w-full h-11 px-4 bg-paper border border-line rounded-lg text-ink placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-ink/20"
                  placeholder="Optional notes"
                />
              </div>
            </div>
          </div>

          <div className="h-px bg-line" />

          {/* Vehicle Assignment */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-ink">Vehicle Assignment</h3>
                <p className="text-sm text-ink-soft">Optional — can also be assigned later from the Vehicles page.</p>
              </div>
              {!showNewVehicle && (
                <button
                  type="button"
                  onClick={() => { setShowNewVehicle(true); setVehicleError(null); }}
                  className="flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  Add New Vehicle
                </button>
              )}
            </div>

            {!showNewVehicle ? (
              <div className="space-y-2">
                <label className="text-sm font-medium text-ink">Assign Vehicle</label>
                <div className="relative">
                  <Car className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft" />
                  <select
                    value={vehicleId}
                    onChange={(e) => setVehicleId(e.target.value)}
                    className="w-full h-11 pl-10 pr-4 bg-paper border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink/20 appearance-none"
                  >
                    <option value="">— No vehicle assigned yet —</option>
                    {vehicles.map(v => (
                      <option key={v.id} value={v.id}>{v.make} {v.model} — {v.plate_number}</option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="border border-line rounded-lg p-4 bg-paper space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-ink">Create New Vehicle</h4>
                  <button
                    type="button"
                    onClick={() => { setShowNewVehicle(false); setVehicleError(null); }}
                    className="p-1 text-ink-soft hover:text-ink rounded transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-soft">Make</label>
                    <input
                      type="text" value={newVehicleMake} onChange={(e) => setNewVehicleMake(e.target.value)}
                      placeholder="e.g. Toyota" className="w-full h-10 px-3 bg-paper-raised border border-line rounded-lg text-ink text-sm focus:outline-none focus:ring-2 focus:ring-ink/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-soft">Model</label>
                    <input
                      type="text" value={newVehicleModel} onChange={(e) => setNewVehicleModel(e.target.value)}
                      placeholder="e.g. Hiace" className="w-full h-10 px-3 bg-paper-raised border border-line rounded-lg text-ink text-sm focus:outline-none focus:ring-2 focus:ring-ink/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-soft">Year</label>
                    <input
                      type="number" value={newVehicleYear} onChange={(e) => setNewVehicleYear(e.target.value)}
                      placeholder="e.g. 2024" className="w-full h-10 px-3 bg-paper-raised border border-line rounded-lg text-ink text-sm focus:outline-none focus:ring-2 focus:ring-ink/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-soft">Plate Number</label>
                    <input
                      type="text" value={newVehiclePlate} onChange={(e) => setNewVehiclePlate(e.target.value)}
                      placeholder="e.g. 8125 RXA" className="w-full h-10 px-3 bg-paper-raised border border-line rounded-lg text-ink text-sm focus:outline-none focus:ring-2 focus:ring-ink/20 uppercase"
                    />
                  </div>
                </div>
                {vehicleError && (
                  <p className="text-sm text-red-600 dark:text-red-400">{vehicleError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => { setShowNewVehicle(false); setVehicleError(null); }}
                    className="h-9 px-3 text-sm font-medium text-ink-soft hover:text-ink rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateVehicle}
                    disabled={isCreatingVehicle}
                    className="h-9 px-4 text-sm font-medium bg-ink text-paper-raised rounded-lg hover:bg-ink-soft transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                  >
                    {isCreatingVehicle ? 'Creating...' : 'Create & Assign'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="h-px bg-line" />

          {/* Account Security */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-ink">Account Security</h3>
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-ink-soft">Account Status</span>
                <button
                  type="button" onClick={() => setStatus(!status)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full ${status ? 'bg-navy' : 'bg-line'}`}
                >
                  <span className={`inline-block h-4 w-4 rounded-full bg-surface ${status ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            <div className="space-y-2 max-w-sm">
              <label className="text-sm font-medium text-ink flex items-center justify-between">
                Password
                <button type="button" onClick={() => setPassword(`${Math.random().toString(36).slice(-7)}42`)} className="text-xs text-ink-soft hover:text-ink underline">
                  Auto-generate
                </button>
              </label>
              <div className="relative">
                <Key className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password} onChange={(e) => setPassword(e.target.value)}
                  required minLength={8} placeholder="Min. 8 chars with at least 1 number"
                  className="w-full h-11 pl-10 pr-14 bg-paper border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft hover:text-ink font-medium">
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="text-xs text-ink-soft">You set this password — share it with the driver so they can log in.</p>
            </div>
          </div>

          {/* Ready Banner */}
          {isValid && (
            <div className="p-4 bg-paper border border-line rounded-lg flex items-start gap-3">
              <CheckCircle className="h-5 w-5 text-navy dark:text-gold shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <p className="text-sm font-medium text-ink">Ready to create account</p>
                <p className="text-xs text-ink-soft mt-1">
                  Creating {status ? 'Active' : 'Inactive'} account for <strong className="text-ink">{name}</strong> (@{loginUsername})
                  {selectedVehicle ? `, assigned to ${selectedVehicle.make} ${selectedVehicle.model}` : ', no vehicle assigned yet'}.
                </p>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-400">
              <strong>Error:</strong> {error}
            </div>
          )}
        </div>

        <div className="bg-paper px-6 py-4 border-t border-line flex justify-end gap-3">
          <Link href="/admin/drivers">
            <button type="button" className="h-10 px-4 rounded-lg font-medium text-ink-soft hover:text-ink hover:bg-line/50 transition-colors">Cancel</button>
          </Link>
          <button
            type="submit" disabled={!isValid || isSubmitting}
            className={`h-10 px-6 rounded-lg font-medium transition-colors ${isValid && !isSubmitting ? 'bg-ink text-paper-raised hover:bg-ink-soft' : 'bg-line text-ink-soft cursor-not-allowed'}`}
          >
            {isSubmitting ? 'Creating...' : 'Create Driver Account'}
          </button>
        </div>
      </form>
    </div>
  );
}