'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertCircle, ArrowRight, Building2, CheckCircle2, Circle, Lock, RotateCcw } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { refreshAdminCounts } from '@/lib/data/adminCounts';
import { currentMonth, monthLabel, previousMonth } from '@/lib/data/settlements';
import { formatAmount } from '@/lib/format';

// Month-end close (money-flow plan §6, Phase 7G): the steps in the order the
// money moves, what is still open in each, and the office's sign-off.

interface CloseStatus {
  period_start: string;
  period_end: string;
  month_ended: boolean;
  handovers_to_review: { count: number; amount: number };
  expenses_to_review: { count: number; amount: number };
  vehicles: { vehicle_id: string; vehicle: string; status: 'missing' | 'draft' | 'finalized'; net_revenue: number | null }[];
  drivers: { driver_id: string; driver: string; status: 'open' | 'closed'; closing_balance: number; carried_forward: number | null }[];
  open_items: string[];
  ready_to_close: boolean;
  closed: boolean;
  closed_at: string | null;
  close_note: string | null;
}

interface CompanyVoucherSummary {
  payer_id: string | null;
  payer_name: string;
  count: number;
  office_flagged_count: number;
  total: number;
}

const fmt = formatAmount;

async function fetchStatus(month: string): Promise<{ status: CloseStatus; companyVouchers: CompanyVoucherSummary[] }> {
  const supabase = createClient();
  const [statusRes, vouchersRes] = await Promise.all([
    supabase.rpc('get_month_close_status', { p_month: `${month}-01` }),
    supabase.rpc('get_month_company_vouchers', { p_month: `${month}-01` }),
  ]);
  if (statusRes.error) throw new Error(statusRes.error.message);
  return {
    status: statusRes.data as CloseStatus,
    companyVouchers: !vouchersRes.error && Array.isArray(vouchersRes.data)
      ? (vouchersRes.data as CompanyVoucherSummary[])
      : [],
  };
}

function Step({ n, title, done, href, action, children }: {
  n: number; title: string; done: boolean; href: string; action: string; children: React.ReactNode;
}) {
  return (
    <Card className={`rounded-xl ${done ? 'border-emerald-200 dark:border-emerald-900/50' : 'border-zinc-200 dark:border-zinc-800'}`}>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-center gap-2">
          {done ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" /> : <Circle className="h-5 w-5 text-zinc-400 shrink-0" />}
          <span className="font-bold">{n}. {title}</span>
          {!done && (
            <Link href={href} className="ml-auto text-xs font-semibold text-navy dark:text-gold flex items-center gap-1">
              {action}<ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
        <div className="text-sm text-zinc-600 dark:text-zinc-400 pl-7 space-y-1">{children}</div>
      </CardContent>
    </Card>
  );
}

export default function MonthClosePage() {
  const [month, setMonth] = useState(previousMonth());
  const [status, setStatus] = useState<CloseStatus | null>(null);
  const [companyVouchers, setCompanyVouchers] = useState<CompanyVoucherSummary[]>([]);
  const [collectingCompanyKey, setCollectingCompanyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');

  const reload = useCallback(async (m: string) => {
    try {
      const res = await fetchStatus(m);
      setStatus(res.status);
      setCompanyVouchers(res.companyVouchers);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let current = true;
    fetchStatus(month)
      .then((res) => {
        if (current) {
          setStatus(res.status);
          setCompanyVouchers(res.companyVouchers);
          setError(null);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (current) {
          setError((e as Error).message);
          setLoading(false);
        }
      });
    return () => {
      current = false;
    };
  }, [month]);

  const collectCompanyMonth = async (cv: CompanyVoucherSummary) => {
    if (!status) return;
    const key = cv.payer_id ?? cv.payer_name;
    setCollectingCompanyKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/collect-company-vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payerId: cv.payer_id,
          payerName: cv.payer_name,
          from: status.period_start,
          to: status.period_end,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.message ?? 'Could not mark company vouchers collected.');
      refreshAdminCounts();
      setNotice(
        `${cv.payer_name}: ${body.collected ?? cv.count} voucher(s) (SAR ${fmt(cv.total)}) collected by Office.`
      );
      await reload(month);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark company vouchers collected.');
    } finally {
      setCollectingCompanyKey(null);
    }
  };

  const changeMonth = (m: string) => {
    if (!m || m === month) return;
    setLoading(true); setNotice(null); setNote(''); setReason('');
    setMonth(m);
  };

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(true); setError(null); setNotice(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) { setError(err.message); return; }
    setNotice(done);
    setNote(''); setReason('');
    await reload(month);
  };

  const s = status;
  const vehiclesOpen = s?.vehicles.filter(v => v.status !== 'finalized') ?? [];
  const driversOpen = s?.drivers.filter(d => d.status !== 'closed') ?? [];

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Month-End Close</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            Close each month in order: review, finalize payouts, settle drivers, then sign off.
          </p>
        </div>
        <label className="text-xs font-semibold text-zinc-500 space-y-1">
          <span>Month</span>
          <Input type="month" max={currentMonth()} value={month} onChange={e => changeMonth(e.target.value)} className="h-9 w-44" />
        </label>
      </header>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />{error}
        </div>
      )}
      {notice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-800 rounded-xl flex items-center gap-3 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />{notice}
        </div>
      )}

      {loading || !s ? (
        <div className="text-center text-zinc-400 py-12 text-sm">{loading ? 'Loading checklist…' : ''}</div>
      ) : (
        <>
          {s.closed && (
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center gap-3 text-sm">
              <Lock className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                <b>{monthLabel(month)} is closed</b>{s.closed_at ? ` on ${new Date(s.closed_at).toLocaleDateString('en-GB')}` : ''}
                {s.close_note ? `. Note: ${s.close_note}` : ''}
              </span>
            </div>
          )}

          <Step n={0} title="Before closing" href={s.handovers_to_review.count ? '/admin/inbox?tab=handovers' : '/admin/inbox?tab=expenses'}
            action="Review"
            done={s.month_ended && s.handovers_to_review.count === 0 && s.expenses_to_review.count === 0}>
            {!s.month_ended && <p>The month has not ended yet.</p>}
            <p>Cash handovers to confirm: <b>{s.handovers_to_review.count}</b>{s.handovers_to_review.count > 0 && ` (SAR ${fmt(s.handovers_to_review.amount)})`}
              {s.handovers_to_review.count > 0 && <Link href="/admin/inbox?tab=handovers" className="text-navy dark:text-gold ml-2">Cash Handovers</Link>}</p>
            <p>Driver/company expenses to review: <b>{s.expenses_to_review.count}</b>{s.expenses_to_review.count > 0 && ` (SAR ${fmt(s.expenses_to_review.amount)})`}
              {s.expenses_to_review.count > 0 && <Link href="/admin/inbox?tab=expenses" className="text-navy dark:text-gold ml-2">Expense Review</Link>}</p>
          </Step>

          <Card className="rounded-xl border-zinc-200 dark:border-zinc-800">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-navy dark:text-gold shrink-0" />
                  <span className="font-bold">Company Vouchers to Collect (Office)</span>
                </div>
                <Link href="/admin/vouchers" className="text-xs font-semibold text-navy dark:text-gold flex items-center gap-1">
                  All Vouchers<ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {companyVouchers.length === 0 ? (
                <p className="text-sm text-zinc-500">All vouchers for {monthLabel(month)} are collected.</p>
              ) : (
                <div className="divide-y divide-line">
                  {companyVouchers.map((cv) => {
                    const key = cv.payer_id ?? cv.payer_name;
                    return (
                      <div key={key} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">{cv.payer_name}</p>
                          <p className="text-xs text-zinc-500">
                            {cv.count} unpaid voucher{cv.count === 1 ? '' : 's'}
                            {cv.office_flagged_count > 0 ? ` · ${cv.office_flagged_count} flagged for Office` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-bold text-amber-600 tabular-nums">
                            SAR {fmt(cv.total)}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            disabled={collectingCompanyKey === key}
                            onClick={() => void collectCompanyMonth(cv)}
                            className="h-8 px-3 text-xs bg-navy hover:bg-navy-deep text-white gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-gold" />
                            {collectingCompanyKey === key ? 'Collecting…' : 'Collect All (Office)'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Step n={1} title="Finalize vehicle payouts" href="/admin/month-end?tab=payouts" action="Salary Runs" done={vehiclesOpen.length === 0}>
            <p>{s.vehicles.length - vehiclesOpen.length} of {s.vehicles.length} finalized.</p>
            {vehiclesOpen.map(v => (
              <p key={v.vehicle_id}>• {v.vehicle}: {v.status === 'missing' ? 'not calculated' : 'draft'}</p>
            ))}
          </Step>

          <Step n={2} title="Settle drivers" href="/admin/month-end?tab=drivers" action="Driver Settlements" done={driversOpen.length === 0}>
            <p>{s.drivers.length - driversOpen.length} of {s.drivers.length} settled.</p>
            {driversOpen.map(d => (
              <p key={d.driver_id}>• {d.driver}: {d.closing_balance > 0 ? `owes the office SAR ${fmt(d.closing_balance)}`
                : d.closing_balance < 0 ? `office owes SAR ${fmt(-d.closing_balance)}` : 'nothing owed'}</p>
            ))}
          </Step>

          <Card className="rounded-xl border-zinc-200 dark:border-zinc-800">
            <CardContent className="p-4 space-y-3">
              {s.closed ? (
                <div className="flex flex-wrap gap-2">
                  <Input placeholder="Reason to reopen" value={reason} onChange={e => setReason(e.target.value)} className="h-9 flex-1 min-w-48" />
                  <Button variant="outline" disabled={busy || !reason.trim()} className="h-9 gap-2"
                    onClick={() => run(() => createClient().rpc('reopen_month', { p_month: `${month}-01`, p_reason: reason }), `${monthLabel(month)} reopened.`)}>
                    <RotateCcw className="h-4 w-4" />Reopen month
                  </Button>
                </div>
              ) : s.ready_to_close ? (
                <div className="flex flex-wrap gap-2">
                  <Input placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} className="h-9 flex-1 min-w-48" />
                  <Button disabled={busy} className="h-9 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => run(() => createClient().rpc('close_month', { p_month: `${month}-01`, p_note: note || null }), `${monthLabel(month)} closed.`)}>
                    <Lock className="h-4 w-4" />Close {monthLabel(month)}
                  </Button>
                </div>
              ) : (
                <div className="text-sm text-zinc-500">
                  <p className="font-semibold text-zinc-700 dark:text-zinc-300">{s.open_items.length} item(s) still open:</p>
                  <ul className="mt-1 space-y-0.5">{s.open_items.map(i => <li key={i}>• {i}</li>)}</ul>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
