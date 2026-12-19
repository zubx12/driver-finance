'use client';

import { Car, Percent, DollarSign, Gift, LogOut, IdCard, Phone, FileCheck2 } from 'lucide-react';
import { clearDriverProfileCache, useDriver } from '@/contexts/DriverContext';
import { DriverLoadingScreen } from '@/components/driver/DriverLoadingScreen';
import { createClient } from '@/lib/supabase/client';
import { db } from '@/lib/db/dexie';
import { formatSar } from '@/lib/format';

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
