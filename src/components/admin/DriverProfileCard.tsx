'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Briefcase,
  Car,
  Check,
  KeyRound,
  Pencil,
  Settings,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AssignmentHistory } from '@/components/admin/AssignmentHistory';
import { DeleteEntityModal } from '@/components/admin/DeleteEntityModal';
import { DriverEmployment } from '@/components/admin/DriverEmployment';
import { ResetDriverPasswordModal } from '@/components/admin/ResetDriverPasswordModal';
import type { DriverLiveBalance } from '@/lib/data/dailyLedger';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';

export interface DriverProfileInfo {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
  phone: string | null;
  iqama_number: string | null;
  iqama_expiry: string | null;
  agreement_notes: string | null;
  agreement_version: number | null;
  agreement_accepted_at: string | null;
  agreement_accepted_version: number | null;
  status: string;
  created_at: string | null;
  last_activity: string | null;
}

export interface DriverProfileVehicle {
  id: string;
  make: string;
  model: string;
  plate_number: string;
  year: number | null;
  since: string | null;
}

export interface DriverProfileCompensation {
  compensation_type: 'commission' | 'fixed_salary';
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
  bonus_rate: number | null;
  effective_from: string;
  effective_to: string | null;
}

const fmtDay = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
  });

export function DriverProfileCard({
  driver,
  vehicle,
  compensation,
  balance,
  liveBalance,
  monthLabel,
  onUpdated,
}: {
  driver: DriverProfileInfo;
  vehicle: DriverProfileVehicle | null;
  compensation: DriverProfileCompensation | null;
  balance: { carried_forward: number; period_start: string } | null;
  liveBalance?: DriverLiveBalance | null;
  monthLabel: string;
  onUpdated: (patch: {
    name: string;
    phone: string | null;
    iqama_number: string | null;
    iqama_expiry: string | null;
    agreement_notes: string | null;
    agreement_accepted_at?: string | null;
  }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState(driver.name);
  const [phoneInput, setPhoneInput] = useState(driver.phone ?? '');
  const [iqamaInput, setIqamaInput] = useState(driver.iqama_number ?? '');
  const [expiryInput, setExpiryInput] = useState(driver.iqama_expiry ?? '');
  const [notesInput, setNotesInput] = useState(driver.agreement_notes ?? '');
  const [bumpAgreement, setBumpAgreement] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [resetPwOpen, setResetPwOpen] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const startEdit = () => {
    setNameInput(driver.name);
    setPhoneInput(driver.phone ?? '');
    setIqamaInput(driver.iqama_number ?? '');
    setExpiryInput(driver.iqama_expiry ?? '');
    setNotesInput(driver.agreement_notes ?? '');
    setBumpAgreement(false);
    setSaveError(null);
    setEditing(true);
  };

  const handleSave = async () => {
    const trimmed = nameInput.trim();
    const trimmedIqama = iqamaInput.trim();
    if (!trimmed) {
      setSaveError('Driver name cannot be empty.');
      return;
    }
    if (trimmedIqama && !/^\d{10}$/.test(trimmedIqama)) {
      setSaveError('Iqama ID must be a 10-digit number.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch('/api/admin/update-driver', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: driver.id,
          name: trimmed,
          phone: phoneInput.trim() || null,
          iqamaNumber: trimmedIqama || null,
          iqamaExpiry: expiryInput || null,
          agreementNotes: notesInput.trim() || null,
          bumpAgreement,
        }),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Could not update driver profile.'));
      onUpdated({
        name: trimmed,
        phone: phoneInput.trim() || null,
        iqama_number: trimmedIqama || null,
        iqama_expiry: expiryInput || null,
        agreement_notes: notesInput.trim() || null,
        ...(bumpAgreement ? { agreement_accepted_at: null } : {}),
      });
      toast.success('Driver profile updated');
      setEditing(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not update driver profile.';
      setSaveError(msg);
      toast.error(msg);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
        {/* Card 1: Driver Details */}
        <Card className="border-line bg-surface gap-0 py-0">
          <CardHeader className="px-5 py-3 [.border-b]:pb-3 flex flex-row items-center justify-between gap-2 border-b border-line space-y-0">
            <CardTitle className="text-sm font-bold text-ink flex items-center gap-2 whitespace-nowrap">
              <UserCheck className="h-4 w-4 text-navy dark:text-gold shrink-0" strokeWidth={1.75} />
              Driver Details
            </CardTitle>
            {!editing && (
              <div className="flex items-center gap-1.5 shrink-0">
                {driver.status !== 'Left' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setResetPwOpen(true)}
                    className="h-8 gap-1.5 rounded-lg text-xs font-semibold border-line"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset Password
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={startEdit}
                  className="h-8 gap-1.5 rounded-lg text-xs font-semibold border-line"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            {saveError && (
              <p role="alert" className="text-xs text-red-600 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800">
                {saveError}
              </p>
            )}

            {editing ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Full Name</span>
                    <Input
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      className="h-9"
                      placeholder="Driver name"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Phone Number</span>
                    <Input
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      className="h-9"
                      placeholder="05XXXXXXXX"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Iqama ID (10 digits)</span>
                    <Input
                      maxLength={10}
                      inputMode="numeric"
                      value={iqamaInput}
                      onChange={(e) => setIqamaInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      className="h-9 font-mono"
                      placeholder="10-digit ID"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-ink-soft">Iqama Expiry</span>
                    <Input
                      type="date"
                      value={expiryInput}
                      onChange={(e) => setExpiryInput(e.target.value)}
                      className="h-9"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Agreement / Settlement Notes</span>
                  <textarea
                    rows={2}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Optional agreement notes"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-slate-400/75 dark:placeholder:text-slate-500/80"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-ink-soft cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bumpAgreement}
                    onChange={(e) => setBumpAgreement(e.target.checked)}
                    className="rounded border-line"
                  />
                  Require driver to re-accept agreement on next login
                </label>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving}
                    onClick={handleSave}
                    className="h-8 gap-1.5 bg-navy hover:bg-navy-deep text-white text-xs font-semibold"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {saving ? 'Saving…' : 'Save Changes'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => setEditing(false)}
                    className="h-8 gap-1 text-xs"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Full Name</dt>
                  <dd className="text-sm font-semibold text-ink mt-1">{driver.name}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Driver Code</dt>
                  <dd className="text-sm font-semibold text-ink mt-1 whitespace-nowrap tabular-nums">{driver.driver_code}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Username</dt>
                  <dd className="text-sm font-semibold text-ink mt-1 whitespace-nowrap">
                    {driver.username ? `@${driver.username}` : 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Phone Number</dt>
                  <dd className="text-sm font-semibold mt-1 whitespace-nowrap tabular-nums">
                    {driver.phone ? (
                      <a href={`tel:${driver.phone}`} className="text-navy dark:text-gold hover:underline">
                        {driver.phone}
                      </a>
                    ) : (
                      <span className="text-ink-soft font-medium">Not added</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Account Status</dt>
                  <dd className="mt-1">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        driver.status === 'Active'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                          : driver.status === 'Leaving'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
                            : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {driver.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    {liveBalance ? 'Running Balance (Till Today)' : 'Carried Balance'}
                  </dt>
                  <dd className="text-sm font-semibold text-ink mt-1 whitespace-nowrap tabular-nums">
                    {(() => {
                      const val = liveBalance
                        ? Number(liveBalance.running_balance)
                        : Number(balance?.carried_forward ?? 0);
                      if (val > 0) return `Driver owes ${formatSar(val)}`;
                      if (val < 0) return `Company owes ${formatSar(-val)}`;
                      return 'SAR 0';
                    })()}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Iqama ID</dt>
                  <dd className="text-sm font-semibold text-ink mt-1 whitespace-nowrap font-mono tabular-nums">
                    {driver.iqama_number || <span className="font-sans text-ink-soft font-medium">Not added</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Iqama Expiry</dt>
                  <dd className="text-sm font-medium text-ink mt-1 whitespace-nowrap">
                    {driver.iqama_expiry ? fmtDay(driver.iqama_expiry) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Work Agreement</dt>
                  <dd className="mt-1 text-xs font-semibold">
                    {driver.agreement_accepted_at &&
                    (driver.agreement_accepted_version ?? 0) >= (driver.agreement_version ?? 1) ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400">
                        Accepted {fmtDay(driver.agreement_accepted_at)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
                        Pending first login
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Account Created</dt>
                  <dd className="text-sm font-medium text-ink mt-1 whitespace-nowrap">
                    {driver.created_at ? fmtDay(driver.created_at) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Last Activity</dt>
                  <dd className="text-sm font-medium text-ink mt-1 whitespace-nowrap">
                    {driver.last_activity ? fmtDay(driver.last_activity) : 'No activity yet'}
                  </dd>
                </div>
                {driver.agreement_notes && (
                  <div className="col-span-2 pt-2 border-t border-line">
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Agreement Notes</dt>
                    <dd className="text-xs text-ink mt-1">{driver.agreement_notes}</dd>
                  </div>
                )}
              </dl>
            )}
          </CardContent>
        </Card>

        {/* Card 2: Vehicle & Pay */}
        <Card className="border-line bg-surface gap-0 py-0">
          <CardHeader className="px-5 py-3 [.border-b]:pb-3 flex flex-row items-center justify-between gap-2 border-b border-line space-y-0">
            <CardTitle className="text-sm font-bold text-ink flex items-center gap-2 whitespace-nowrap">
              <Car className="h-4 w-4 text-navy dark:text-gold shrink-0" strokeWidth={1.75} />
              Vehicle &amp; Pay
            </CardTitle>
            {vehicle && (
              <div className="flex items-center gap-2 shrink-0">
                <Link href={`/admin/vehicles/${vehicle.id}`}>
                  <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold border-line">
                    Records
                  </Button>
                </Link>
                <Link href={`/admin/vehicles/${vehicle.id}/setup`}>
                  <Button variant="outline" size="sm" className="h-8 gap-1 rounded-lg text-xs font-semibold border-line">
                    <Settings className="h-3.5 w-3.5" />
                    Setup
                  </Button>
                </Link>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-5 flex flex-col justify-between gap-4">
            {vehicle ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Vehicle</dt>
                  <dd className="text-sm font-semibold text-ink mt-1">
                    {vehicle.make} {vehicle.model}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Plate Number</dt>
                  <dd className="text-sm font-semibold text-ink mt-1 whitespace-nowrap">{vehicle.plate_number}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Model Year</dt>
                  <dd className="text-sm font-medium text-ink mt-1 tabular-nums">{vehicle.year ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">Assigned Since</dt>
                  <dd className="text-sm font-medium text-ink mt-1 whitespace-nowrap">
                    {vehicle.since ? fmtDay(vehicle.since) : '—'}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="p-3.5 rounded-xl border border-line bg-zinc-50 dark:bg-zinc-900/40 flex items-center justify-between gap-3">
                <span className="text-sm text-ink-soft">No vehicle assigned currently.</span>
                <Link href="/admin/vehicles">
                  <Button variant="outline" size="sm" className="h-8 text-xs font-semibold">
                    Assign Vehicle
                  </Button>
                </Link>
              </div>
            )}

            <div className="pt-4 border-t border-line">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft mb-2.5">
                Compensation · {monthLabel}
              </p>
              {compensation ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
                  <div>
                    <dt className="text-xs text-ink-soft">
                      {compensation.compensation_type === 'commission'
                        ? 'Commission on net revenue'
                        : 'Monthly fixed salary'}
                    </dt>
                    <dd className="text-lg font-bold text-navy dark:text-gold tabular-nums mt-0.5">
                      {compensation.compensation_type === 'commission'
                        ? `${compensation.commission_percentage}% Commission`
                        : formatSar(compensation.fixed_salary_amount)}
                      {Number(compensation.bonus_rate) > 0
                        ? ` + ${compensation.bonus_rate}% Bonus`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-soft">Effective Period</dt>
                    <dd className="text-sm font-medium text-ink mt-1 whitespace-nowrap">
                      {fmtDay(compensation.effective_from)}
                      {compensation.effective_to ? ` – ${fmtDay(compensation.effective_to)}` : ' – Present'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-ink-soft">No pay terms configured for this month.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Card 3: Employment & Offboarding */}
      <Card className="border-line bg-surface gap-0 py-0">
        <CardHeader className="px-5 py-3 [.border-b]:pb-3 border-b border-line space-y-0">
          <CardTitle className="text-sm font-bold text-ink flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-navy dark:text-gold shrink-0" strokeWidth={1.75} />
            Employment &amp; Offboarding
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5">
          <DriverEmployment
            driverId={driver.id}
            status={driver.status}
            onChanged={() => window.location.reload()}
          />
        </CardContent>
      </Card>

      <AssignmentHistory driverId={driver.id} />

      {/* Danger Zone: Delete Driver once dues are clear */}
      <Card className="border-danger/30 bg-surface gap-0 py-0">
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-ink">Delete Driver</h3>
            <p className="text-xs text-ink-soft mt-0.5">
              Allowed once balance is SAR 0 with no waiting handovers or pending corrections. Past ledgers stay intact if rides exist.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteOpen(true)}
            className="h-9 gap-1.5 border-danger/40 text-danger hover:bg-red-50 hover:text-danger dark:hover:bg-red-950/30 shrink-0"
          >
            <Trash2 className="h-4 w-4" />
            Delete Driver
          </Button>
        </CardContent>
      </Card>

      <DeleteEntityModal
        type="driver"
        entityId={driver.id}
        entityName={driver.name}
        confirmMatch={driver.name}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => router.push('/admin/drivers')}
      />

      <ResetDriverPasswordModal
        driverId={driver.id}
        driverName={driver.name}
        username={driver.username}
        open={resetPwOpen}
        onOpenChange={setResetPwOpen}
      />
    </div>
  );
}
