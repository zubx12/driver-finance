'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  CircleAlert,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatSar } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';

// Clearance before a leaving driver is closed (docs/driver-profile-plan.md §5,
// L3). Every line must be clear; the office confirms the phone's entries were
// uploaded and approves. Then the driver is Left; every record is kept.

interface Line {
  key: string;
  label: string;
  ok: boolean | null;
  detail: string;
}

interface Clearance {
  status: string;
  lines: Line[];
  ready: boolean;
  final_settlement_month: string | null;
  total_written_off: number;
  vouchers_outstanding: { count: number; amount: number };
  clearance: { approved_at: string; note: string | null; total_written_off: number } | null;
}

const clearanceLink = (key: string, driverId: string): { href: string; label: string } | undefined => {
  if (key === 'handovers') return { href: '/admin/inbox?tab=handovers', label: 'Cash Handovers' };
  if (key === 'corrections') return { href: '/admin/inbox?tab=corrections', label: 'Corrections' };
  if (key === 'payouts' || key === 'settlements' || key === 'final_balance') {
    return { href: `/admin/drivers/${driverId}?tab=cash`, label: 'Cash & Settlements' };
  }
  return undefined;
};

export function DriverClearance({
  driverId,
  onChanged,
}: {
  driverId: string;
  onChanged: () => void;
}) {
  const [data, setData] = useState<Clearance | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchClearance = useCallback(async () => {
    const { data: d, error: err } = await createClient().rpc('get_driver_clearance', {
      p_driver_id: driverId,
    });
    if (err) throw new Error(err.message);
    return d as Clearance;
  }, [driverId]);

  useEffect(() => {
    let current = true;
    fetchClearance()
      .then((d) => {
        if (current) setData(d);
      })
      .catch((e) => {
        if (current) setError((e as Error).message);
      });
    return () => {
      current = false;
    };
  }, [fetchClearance]);

  const approve = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().rpc('approve_driver_clearance', {
      p_driver_id: driverId,
      p_entries_uploaded: confirmed,
      p_note: note || null,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    onChanged();
  };

  if (!data) {
    return error ? (
      <p role="alert" className="text-sm text-red-600">
        {error}
      </p>
    ) : null;
  }

  const blockerLines = data.lines.filter((l) => l.ok === false);
  const passedLines = data.lines.filter((l) => l.ok === true);
  const manualLine = data.lines.find((l) => l.ok === null);
  const isLeft = data.status === 'Left';

  return (
    <Card className="border-line bg-surface gap-0 py-0">
      <CardHeader className="px-5 py-3.5 [.border-b]:pb-3.5 border-b border-line flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-sm font-bold text-ink flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-navy dark:text-gold shrink-0" strokeWidth={1.75} />
          {isLeft ? 'Offboarding Clearance Approved' : 'Offboarding Clearance Checklist'}
        </CardTitle>

        {isLeft ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400">
            Cleared &amp; Closed
          </span>
        ) : blockerLines.length > 0 ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            {blockerLines.length} Action{blockerLines.length === 1 ? '' : 's'} Needed
          </span>
        ) : (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400">
            Ready to Approve
          </span>
        )}
      </CardHeader>

      <CardContent className="p-5 space-y-4 text-sm">
        {data.clearance && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/20 px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200">
            Approved on{' '}
            <span className="font-semibold">
              {new Date(data.clearance.approved_at).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                timeZone: 'Asia/Riyadh',
              })}
            </span>
            {Number(data.clearance.total_written_off) > 0 &&
              ` · ${formatSar(data.clearance.total_written_off)} written off`}
            {data.clearance.note && ` · Note: ${data.clearance.note}`}
            {' · All historical records remain preserved.'}
          </div>
        )}

        {/* Blocking Items (Action Required) */}
        {blockerLines.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              Action Required Before Approval
            </p>
            <div className="space-y-2">
              {blockerLines.map((l) => {
                const actionLink = clearanceLink(l.key, driverId);
                return (
                <div
                  key={l.key}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/20 px-3.5 py-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <CircleAlert className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs sm:text-sm font-semibold text-ink">{l.label}</p>
                      <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">{l.detail}</p>
                    </div>
                  </div>
                  {actionLink && (
                    <Link
                      href={actionLink.href}
                      className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40 shrink-0"
                    >
                      Open {actionLink.label} →
                    </Link>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Completed Checks Grid */}
        {passedLines.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
              Completed Checks ({passedLines.length})
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {passedLines.map((l) => (
                <div
                  key={l.key}
                  className="flex items-start gap-2 rounded-lg border border-line bg-zinc-50/60 dark:bg-zinc-900/30 px-3 py-2"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">{l.label}</p>
                    <p className="text-[11px] text-ink-soft truncate" title={l.detail}>
                      {l.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Outstanding Vouchers Info */}
        {data.vouchers_outstanding.count > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-line bg-slate-50/70 dark:bg-slate-900/40 px-3.5 py-2.5 text-xs text-ink-soft">
            <Info className="h-4 w-4 text-navy dark:text-gold shrink-0 mt-0.5" />
            <span>
              <strong className="text-ink">
                {data.vouchers_outstanding.count} outstanding voucher(s) (
                {formatSar(data.vouchers_outstanding.amount)})
              </strong>{' '}
              from this driver&apos;s rides remain owed to the company and do not block clearance.
            </span>
          </div>
        )}

        {/* Final Confirmation & Approval Box */}
        {data.status === 'Leaving' && (
          <div className="rounded-xl border border-line bg-zinc-50/70 dark:bg-zinc-900/40 p-4 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-line accent-navy cursor-pointer"
              />
              <div>
                <p className="text-xs sm:text-sm font-semibold text-ink">
                  I confirmed with the driver that every entry on their phone has been uploaded.
                </p>
                {manualLine && (
                  <p className="text-[11px] text-ink-soft mt-0.5">{manualLine.detail}</p>
                )}
              </div>
            </label>

            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                placeholder="Clearance note (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="h-9 flex-1 bg-surface text-xs"
              />
              <Button
                type="button"
                disabled={busy || !data.ready || !confirmed}
                onClick={() => void approve()}
                className="h-9 px-4 bg-navy hover:bg-navy-deep text-white text-xs font-semibold gap-1.5 shrink-0"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy ? 'Approving…' : 'Approve Clearance'}
              </Button>
            </div>

            <p className="text-[11px] text-ink-soft">
              {!data.ready
                ? 'Resolve every item in "Action Required" first. Approving closes the driver’s login while keeping all records (driver can rejoin later).'
                : 'Approving closes the driver’s login immediately while preserving all records (driver can rejoin later).'}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
