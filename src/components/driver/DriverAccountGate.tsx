'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Car, CheckCircle2, DoorClosed, FileCheck2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { clearDriverProfileCache, useDriver } from '@/contexts/DriverContext';
import { DriverLoadingScreen } from '@/components/driver/DriverLoadingScreen';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';
import { friendlyDriverError } from '@/lib/driver/friendlyError';

// Driver leaving + First-Login Work & Settlement Agreement:
// - Left (or not linked): account closed screen.
// - Leaving: banner reminding driver to upload remaining entries and hand over cash.
// - First login (or bumped agreement version): driver must review & accept their
//   Iqama, assigned vehicle, pay terms, and settlement agreement before using the app.

const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function LeavingBanner({ driverId }: { driverId: string }) {
  const [lastDay, setLastDay] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    createClient()
      .rpc('get_driver_employment', { p_driver_id: driverId })
      .then(({ data }) => {
        const d =
          (data as { current?: { last_working_day?: string | null } } | null)?.current
            ?.last_working_day ?? null;
        if (current) setLastDay(d);
      });
    return () => {
      current = false;
    };
  }, [driverId]);

  return (
    <div
      role="status"
      className="m-4 mb-0 p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-800 dark:text-amber-300 flex gap-2"
    >
      <Info className="h-4 w-4 shrink-0 mt-0.5" />
      <p>
        {lastDay ? (
          <>
            Your last working day was <b>{fmtDate(lastDay)}</b>.{' '}
          </>
        ) : (
          'You are leaving the company. '
        )}
        Keep the app open until all your entries are uploaded, and hand over the cash you hold. The
        office will then settle your final payment.
      </p>
    </div>
  );
}

function FirstLoginAgreementScreen() {
  const {
    driverName,
    username,
    phone,
    iqamaNumber,
    vehicleMake,
    vehicleModel,
    vehiclePlate,
    payType,
    commissionRate,
    fixedSalary,
    bonusRate,
    agreementNotes,
    agreementVersion,
    reload,
  } = useDriver();

  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const handleAccept = async () => {
    if (!checked) return;
    setSubmitting(true);
    setError(null);
    try {
      const { error: rpcErr } = await createClient().rpc('accept_driver_agreement', {
        p_version: agreementVersion,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      toast.success('Work Agreement Accepted', 'Your account is ready.');
      reload();
    } catch (e) {
      const msg = friendlyDriverError(e, 'Could not save agreement acceptance.');
      setError(msg);
      toast.error('Agreement Not Saved', msg);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 p-4 flex items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-lg overflow-hidden">
        <div className="bg-navy text-white px-5 py-4">
          <div className="flex items-center gap-2 text-gold text-xs font-bold uppercase tracking-wider">
            <FileCheck2 className="h-4 w-4" />
            Work Agreement
          </div>
          <h1 className="text-lg font-bold mt-1">Hi, {driverName}</h1>
          <p className="text-xs text-white/80 mt-0.5">
            Check your car and pay details, then tap Accept.
          </p>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {/* Identity */}
          <div className="rounded-xl border border-line bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-2 text-xs">
            <p className="font-bold uppercase tracking-wider text-ink-soft">Your Details</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-ink-soft block">Username</span>
                <strong className="text-ink">@{username}</strong>
              </div>
              <div>
                <span className="text-ink-soft block">Iqama ID</span>
                <strong className="text-ink font-mono">{iqamaNumber || 'On file'}</strong>
              </div>
              <div>
                <span className="text-ink-soft block">Phone</span>
                <strong className="text-ink">{phone || 'Not added'}</strong>
              </div>
              <div>
                <span className="text-ink-soft block">Car</span>
                <strong className="text-ink inline-flex items-center gap-1">
                  {vehiclePlate ? (
                    <>
                      <Car className="h-3.5 w-3.5 text-navy dark:text-gold" />
                      {vehicleMake} {vehicleModel} ({vehiclePlate})
                    </>
                  ) : (
                    'Not assigned'
                  )}
                </strong>
              </div>
            </div>
          </div>

          {/* Pay Terms */}
          <div className="rounded-xl border border-line p-3.5 space-y-1 text-xs">
            <p className="font-bold uppercase tracking-wider text-ink-soft">Your Pay</p>
            {payType === 'commission' ? (
              <p className="text-sm font-bold text-navy dark:text-gold">
                {commissionRate ?? 0}% of Net Revenue
              </p>
            ) : payType === 'fixed_salary' ? (
              <p className="text-sm font-bold text-navy dark:text-gold">
                {formatSar(fixedSalary ?? 0)} / month
                {bonusRate > 0 ? ` + ${bonusRate}% bonus` : ''}
              </p>
            ) : (
              <p className="text-ink-soft">Set by office admin.</p>
            )}
          </div>

          {/* Rules */}
          <div className="rounded-xl border border-line p-3.5 space-y-1.5 text-xs text-ink-soft">
            <p className="font-bold uppercase tracking-wider text-ink-soft">Daily Rules</p>
            <ul className="space-y-1 list-disc pl-4">
              <li>Add every ride the same day.</li>
              <li>Take a receipt photo for every expense.</li>
              <li>Office confirms cash handovers.</li>
            </ul>
            {agreementNotes && (
              <p className="mt-2 pt-2 border-t border-line text-ink font-medium">
                Note: {agreementNotes}
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-xs text-red-600 font-medium">
              {error}
            </p>
          )}

          <label className="flex items-center gap-3 text-sm font-medium text-ink cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="h-5 w-5 rounded border-line"
            />
            <span>I agree to these terms.</span>
          </label>

          <Button
            type="button"
            disabled={!checked || submitting}
            onClick={handleAccept}
            className="w-full h-12 rounded-xl bg-navy hover:bg-navy-deep text-white font-bold gap-2"
          >
            <CheckCircle2 className="h-5 w-5" />
            {submitting ? 'Saving…' : 'Accept & Start'}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function DriverAccountGate({ children }: { children: ReactNode }) {
  const {
    loading,
    accountClosed,
    status,
    driverId,
    agreementAcceptedAt,
    agreementAcceptedVersion,
    agreementVersion,
  } = useDriver();

  if (loading) {
    return <DriverLoadingScreen />;
  }

  if (accountClosed) {
    return (
      <div className="flex flex-col items-center justify-center text-center gap-3 px-6 py-24">
        <DoorClosed className="h-10 w-10 text-zinc-400" />
        <h1 className="text-lg font-bold">Your driver account is closed</h1>
        <p className="text-sm text-zinc-500 max-w-xs">
          This account is no longer active. If you think this is a mistake, contact the office.
        </p>
        <Button
          variant="outline"
          onClick={async () => {
            clearDriverProfileCache();
            await createClient().auth.signOut();
            window.location.href = '/login/driver';
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }

  const needsAgreement =
    Boolean(driverId) &&
    status !== 'Left' &&
    (!agreementAcceptedAt || (agreementAcceptedVersion ?? 0) < agreementVersion);

  if (needsAgreement) {
    return <FirstLoginAgreementScreen />;
  }

  return (
    <>
      {status === 'Leaving' && driverId && <LeavingBanner driverId={driverId} />}
      {children}
    </>
  );
}
