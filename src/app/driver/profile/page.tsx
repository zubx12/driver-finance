'use client';

import { useState } from 'react';
import {
  Car,
  Percent,
  DollarSign,
  Gift,
  LogOut,
  IdCard,
  Phone,
  FileCheck2,
  KeyRound,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { clearDriverProfileCache, useDriver } from '@/contexts/DriverContext';
import { DriverLoadingScreen } from '@/components/driver/DriverLoadingScreen';
import { InstallAppButton } from '@/components/driver/InstallAppButton';
import { PushReminderOptIn } from '@/components/driver/PushReminderOptIn';
import { createClient } from '@/lib/supabase/client';
import { db } from '@/lib/db/dexie';
import { formatSar } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/ToastProvider';
import { validateDriverPassword } from '@/lib/auth/password';
import { friendlyDriverError } from '@/lib/driver/friendlyError';

export default function DriverProfilePage() {
  const {
    driverId,
    driverName,
    username,
    phone,
    iqamaNumber,
    agreementAcceptedAt,
    status,
    vehicleMake,
    vehicleModel,
    vehiclePlate,
    vehicleId,
    payType,
    commissionRate,
    fixedSalary,
    bonusRate,
    loading,
  } = useDriver();

  const toast = useToast();
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPw) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPwError('Connect to internet to change your password.');
      return;
    }
    if (!currentPassword) {
      setPwError('Enter your current password.');
      return;
    }
    const validationErr = validateDriverPassword(newPassword);
    if (validationErr) {
      setPwError(validationErr);
      return;
    }

    setSavingPw(true);
    setPwError(null);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email ?? (username ? `${username}@driverfinance.internal` : '');
      if (!email) {
        setPwError('Please sign in again before changing your password.');
        return;
      }

      const verify = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (verify.error) {
        setPwError('Current password is incorrect.');
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) {
        setPwError(friendlyDriverError(updateErr, 'Could not update password.'));
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setPwOpen(false);
      toast.success('Password Changed', 'Use your new password next time you sign in.');
    } catch (err) {
      setPwError(friendlyDriverError(err, 'Could not update password.'));
    } finally {
      setSavingPw(false);
    }
  };

  // Keep unsynced local entries safe on phone tag-locked to this driver before signing out.
  const handleLogout = async () => {
    const { syncAll, getUnsyncedCounts } = await import('@/lib/data/syncQueue');

    let { pending, failed } = await getUnsyncedCounts();
    if (pending + failed > 0 && navigator.onLine) {
      await syncAll({ driverId, vehicleId: vehicleId ?? null }, true).catch(() => null);
      ({ pending, failed } = await getUnsyncedCounts());
    }
    const unsynced = pending + failed;

    if (unsynced > 0) {
      const ok = confirm(
        `${unsynced} item${unsynced > 1 ? 's are' : ' is'} not uploaded yet. They stay on this phone until you sign in again. Sign out?`,
      );
      if (!ok) return;

      await db.rides.filter((r) => r.syncStatus !== 'synced' && !r.driverId).modify({ driverId });
      await db.expenses.filter((e) => e.syncStatus !== 'synced' && !e.driverId).modify({ driverId });

      clearDriverProfileCache();
      await createClient().auth.signOut();
      await db.rides.where('syncStatus').equals('synced').delete();
      await db.expenses.where('syncStatus').equals('synced').delete();
    } else {
      if (!confirm('Sign out?')) return;
      clearDriverProfileCache();
      await createClient().auth.signOut();
      await db.delete();
      await db.open();
    }
    window.location.href = '/login/driver';
  };

  const initials = driverName
    ? driverName
        .split(' ')
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : '?';

  if (loading) {
    return <DriverLoadingScreen />;
  }

  return (
    <div className="p-4 space-y-4">
      <header className="pt-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Profile</h1>
      </header>

      {/* Driver Name & Status */}
      <div className="bg-surface rounded-2xl border border-line p-4 flex items-center gap-4">
        <div className="h-14 w-14 rounded-full bg-navy text-gold flex items-center justify-center text-xl font-bold shrink-0">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-ink truncate">{driverName || 'Driver'}</h2>
          <p className="text-xs text-ink-soft">@{username}</p>
          <span
            className={`inline-flex items-center gap-1.5 mt-1 text-xs font-bold px-2.5 py-0.5 rounded-full ${
              status === 'Active'
                ? 'bg-success/10 text-success'
                : 'bg-warning/10 text-warning'
            }`}
          >
            {status}
          </span>
        </div>
      </div>

      {/* Single Clean Details List */}
      <div className="bg-surface rounded-2xl border border-line divide-y divide-line">
        <div className="flex items-center gap-3 p-4">
          <div className="h-10 w-10 rounded-xl bg-navy/10 flex items-center justify-center shrink-0">
            <Car className="h-5 w-5 text-navy dark:text-gold" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-soft font-medium">My Car</p>
            {vehicleId ? (
              <p className="font-bold text-ink truncate">
                {vehicleMake} {vehicleModel} · {vehiclePlate}
              </p>
            ) : (
              <p className="text-sm text-ink-soft">No car assigned</p>
            )}
          </div>
        </div>

        {payType === 'commission' && (
          <div className="flex items-center gap-3 p-4">
            <div className="h-10 w-10 rounded-xl bg-success/10 flex items-center justify-center shrink-0">
              <Percent className="h-5 w-5 text-success" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-ink-soft font-medium">My Pay</p>
              <p className="font-bold text-ink">{commissionRate ?? 0}% of Net</p>
            </div>
          </div>
        )}

        {payType === 'fixed_salary' && (
          <>
            <div className="flex items-center gap-3 p-4">
              <div className="h-10 w-10 rounded-xl bg-navy/10 flex items-center justify-center shrink-0">
                <DollarSign className="h-5 w-5 text-navy dark:text-gold" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-ink-soft font-medium">My Salary</p>
                <p className="font-bold text-ink">{formatSar(fixedSalary ?? 0)} / month</p>
              </div>
            </div>
            {bonusRate > 0 && (
              <div className="flex items-center gap-3 p-4">
                <div className="h-10 w-10 rounded-xl bg-warning/10 flex items-center justify-center shrink-0">
                  <Gift className="h-5 w-5 text-warning" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-ink-soft font-medium">Bonus</p>
                  <p className="font-bold text-ink">{bonusRate}% of Net</p>
                </div>
              </div>
            )}
          </>
        )}

        <div className="flex items-center gap-3 p-4">
          <div className="h-10 w-10 rounded-xl bg-canvas flex items-center justify-center shrink-0">
            <IdCard className="h-5 w-5 text-navy dark:text-gold" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-soft font-medium">Iqama ID</p>
            <p className="font-bold font-mono text-ink">{iqamaNumber || 'Not added'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-4">
          <div className="h-10 w-10 rounded-xl bg-canvas flex items-center justify-center shrink-0">
            <Phone className="h-5 w-5 text-navy dark:text-gold" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-soft font-medium">Phone</p>
            <p className="font-bold text-ink">{phone || 'Not added'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-4">
          <div className="h-10 w-10 rounded-xl bg-success/10 flex items-center justify-center shrink-0">
            <FileCheck2 className="h-5 w-5 text-success" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-soft font-medium">Work Agreement</p>
            <p className="font-bold text-ink">
              {agreementAcceptedAt
                ? `Accepted ${new Date(agreementAcceptedAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'Asia/Riyadh',
                  })}`
                : 'Accepted'}
            </p>
          </div>
        </div>
      </div>

      {/* Install on Phone */}
      <InstallAppButton variant="card" />

      {/* Phone Alerts Toggle */}
      <PushReminderOptIn variant="profile" />

      {/* Change Password */}
      <div className="bg-surface rounded-2xl border border-line overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setPwOpen((v) => !v);
            setPwError(null);
          }}
          className="w-full flex items-center justify-between p-4 text-left cursor-pointer hover:bg-canvas/60"
        >
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-navy/10 flex items-center justify-center shrink-0">
              <KeyRound className="h-5 w-5 text-navy dark:text-gold" />
            </div>
            <div>
              <p className="font-bold text-sm text-ink">Change Password</p>
              <p className="text-xs text-ink-soft">Set your own login password</p>
            </div>
          </div>
          {pwOpen ? (
            <ChevronUp className="h-5 w-5 text-ink-soft" />
          ) : (
            <ChevronDown className="h-5 w-5 text-ink-soft" />
          )}
        </button>

        {pwOpen && (
          <form onSubmit={handleChangePassword} className="p-4 pt-2 border-t border-line space-y-3">
            <div className="space-y-1">
              <label htmlFor="drv-cur-pw" className="text-xs font-semibold text-ink-soft">
                Current Password
              </label>
              <Input
                id="drv-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setPwError(null);
                }}
                placeholder="Enter current password"
                className="h-11 rounded-xl"
                autoComplete="current-password"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="drv-new-pw" className="text-xs font-semibold text-ink-soft">
                New Password (min 8 chars + 1 number)
              </label>
              <div className="relative">
                <Input
                  id="drv-new-pw"
                  type={showNewPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPwError(null);
                  }}
                  placeholder="Enter new password"
                  className="h-11 pr-10 rounded-xl"
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showNewPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft cursor-pointer"
                >
                  {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {pwError && (
              <p role="alert" className="text-xs font-semibold text-danger">
                {pwError}
              </p>
            )}

            <Button
              type="submit"
              disabled={savingPw}
              className="w-full h-11 rounded-xl bg-navy text-white font-bold"
            >
              {savingPw ? 'Saving…' : 'Update Password'}
            </Button>
          </form>
        )}
      </div>

      {/* Sign Out */}
      <button
        type="button"
        onClick={handleLogout}
        className="w-full h-14 flex items-center justify-center gap-2 bg-danger/10 border border-danger/25 rounded-2xl text-danger font-bold hover:bg-danger/15 cursor-pointer"
      >
        <LogOut className="h-5 w-5" />
        Sign Out
      </button>
    </div>
  );
}
