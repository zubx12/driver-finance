'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckSquare,
  Download,
  RefreshCw,
  Search,
  SendHorizontal,
  Square,
  Wallet,
  X,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { downloadCsv } from '@/lib/csv';
import { riyadhToday } from '@/lib/dates';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';
import type { PayrollDriverRow } from '@/app/api/admin/payouts/route';
import type { PayoutType } from '@/lib/data/settlements';

type FilterTab = 'payable' | 'all' | 'driver_owes' | 'cleared';

const PAGE_SIZE = 25;

export default function PayrollScreen() {
  const toast = useToast();
  const [rows, setRows] = useState<PayrollDriverRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FilterTab>('payable');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  // Single or batch pay modal
  const [payTargets, setPayTargets] = useState<PayrollDriverRow[] | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [payoutType, setPayoutType] = useState<PayoutType>('commission');
  const [method, setMethod] = useState<'bank_transfer' | 'cash'>('bank_transfer');
  const [payoutDate, setPayoutDate] = useState(riyadhToday());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refreshRows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/payouts');
      const body = (await res.json().catch(() => ({}))) as {
        rows?: PayrollDriverRow[];
        message?: string;
      };
      if (!res.ok) throw new Error(body.message ?? 'Could not load payroll queue');
      setRows(body.rows ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payroll');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/payouts')
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as {
          rows?: PayrollDriverRow[];
          message?: string;
        };
        if (!res.ok) throw new Error(body.message ?? 'Could not load payroll queue');
        return body.rows ?? [];
      })
      .then((next) => {
        if (active) {
          setRows(next);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load payroll');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const summary = useMemo(() => {
    let totalOwedToDrivers = 0;
    let payableDriversCount = 0;
    let totalOwedByDrivers = 0;
    let totalPaidSoFar = 0;

    for (const r of rows) {
      totalPaidSoFar += r.payoutsPaid;
      if (r.runningBalance < -0.01) {
        totalOwedToDrivers += -r.runningBalance;
        payableDriversCount += 1;
      } else if (r.runningBalance > 0.01) {
        totalOwedByDrivers += r.runningBalance;
      }
    }
    return {
      totalOwedToDrivers,
      payableDriversCount,
      totalOwedByDrivers,
      totalPaidSoFar,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (tab === 'payable' && r.runningBalance >= -0.01) return false;
      if (tab === 'driver_owes' && r.runningBalance <= 0.01) return false;
      if (tab === 'cleared' && Math.abs(r.runningBalance) > 0.01) return false;
      if (!q) return true;
      return [r.name, r.driverCode, r.vehiclePlate, r.iban, r.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, tab, search]);

  const visible = filtered.slice(0, limit);
  const payableVisible = visible.filter((r) => r.runningBalance < -0.01);
  const selectedRows = rows.filter((r) => selectedIds[r.driverId] && r.runningBalance < -0.01);

  const toggleAllVisible = () => {
    const allChecked =
      payableVisible.length > 0 && payableVisible.every((r) => selectedIds[r.driverId]);
    setSelectedIds((prev) => {
      const next = { ...prev };
      for (const r of payableVisible) {
        next[r.driverId] = !allChecked;
      }
      return next;
    });
  };

  const openPayModal = (targets: PayrollDriverRow[]) => {
    if (targets.length === 0) return;
    setPayTargets(targets);
    if (targets.length === 1) {
      const owed = targets[0].runningBalance < 0 ? -targets[0].runningBalance : 0;
      setCustomAmount(owed > 0 ? String(Math.round(owed * 100) / 100) : '');
      setPayoutType(owed > 0 ? 'commission' : 'advance');
    } else {
      setCustomAmount('');
      setPayoutType('salary');
    }
    setMethod('bank_transfer');
    setPayoutDate(riyadhToday());
    setReference('');
    setNotes('');
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTargets || payTargets.length === 0 || submitting) return;

    const items =
      payTargets.length === 1
        ? [
            {
              driverId: payTargets[0].driverId,
              amount: Number(customAmount),
              payoutDate,
              payoutType,
              method,
              reference: reference.trim() || undefined,
              notes: notes.trim() || undefined,
              periodMonth: riyadhToday().slice(0, 7),
            },
          ]
        : payTargets.map((t, i) => ({
            driverId: t.driverId,
            amount: Math.round(-t.runningBalance * 100) / 100,
            payoutDate,
            payoutType,
            method,
            reference: reference.trim() ? `${reference.trim()}-${i + 1}` : undefined,
            notes: notes.trim() || undefined,
            periodMonth: riyadhToday().slice(0, 7),
          }));

    if (items.some((it) => !Number.isFinite(it.amount) || it.amount <= 0)) {
      toast.error('Every selected payout must have an amount greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message ?? 'Batch payout failed');
      const totalPaid = items.reduce((s, it) => s + it.amount, 0);
      toast.success(
        `Paid ${formatSar(totalPaid)} across ${items.length} driver${items.length === 1 ? '' : 's'}`
      );
      setPayTargets(null);
      setSelectedIds({});
      await refreshRows();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record payouts');
    } finally {
      setSubmitting(false);
    }
  };

  const exportPayrollCsv = () => {
    const csvRows = [
      [
        'Driver Code',
        'Driver Name',
        'Iqama',
        'Vehicle',
        'Pay Terms',
        'Bank Name',
        'IBAN',
        'Earned Pay',
        'Cash + V',
        'Driver Expenses',
        'Handovers',
        'Already Paid',
        'Net Balance (+ Driver Owes / - Company Owes)',
        'Payable Amount',
      ],
      ...filtered.map((r) => [
        r.driverCode,
        r.name,
        r.iqamaNumber ?? '',
        r.vehiclePlate ?? '',
        r.payTermsLabel,
        r.bankName ?? '',
        r.iban ?? '',
        r.earnedPay,
        r.cashAndVouchers,
        r.expensesPaid,
        r.handoversConfirmed,
        r.payoutsPaid,
        r.runningBalance,
        r.runningBalance < 0 ? Math.round(-r.runningBalance * 100) / 100 : 0,
      ]),
    ];
    downloadCsv(`driver-payroll-${riyadhToday()}.csv`, csvRows);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2.5">
            <Wallet className="h-7 w-7 text-navy dark:text-gold" />
            Driver Payroll &amp; Payouts
          </h1>
          <p className="text-zinc-500 dark:text-zinc-400 text-sm mt-1">
            Pay salaries, commissions, or mid-month advances directly from live running balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refreshRows()} disabled={loading} className="h-9 gap-1.5">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportPayrollCsv} disabled={filtered.length === 0} className="h-9 gap-1.5">
            <Download className="h-4 w-4" />
            Bank / Payroll CSV
          </Button>
          {selectedRows.length > 0 && (
            <Button
              size="sm"
              onClick={() => openPayModal(selectedRows)}
              className="h-9 gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <SendHorizontal className="h-4 w-4" />
              Pay Selected ({selectedRows.length} ·{' '}
              {formatSar(selectedRows.reduce((s, r) => s + -r.runningBalance, 0))})
            </Button>
          )}
        </div>
      </header>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/40 dark:bg-emerald-950/20">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Total Owed to Drivers
            </p>
            <p className="text-2xl font-bold tabular-nums text-emerald-900 dark:text-emerald-200 mt-1">
              {formatSar(summary.totalOwedToDrivers)}
            </p>
            <p className="text-xs text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
              {summary.payableDriversCount} driver{summary.payableDriversCount === 1 ? '' : 's'} ready to pay
            </p>
          </CardContent>
        </Card>

        <Card className="border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Total Driver Cash Debt
            </p>
            <p className="text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-200 mt-1">
              {formatSar(summary.totalOwedByDrivers)}
            </p>
            <p className="text-xs text-amber-700/80 dark:text-amber-400/80 mt-0.5">
              Drivers holding cash to give office
            </p>
          </CardContent>
        </Card>

        <Card className="border-line bg-surface">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              Payouts Already Sent
            </p>
            <p className="text-2xl font-bold tabular-nums text-ink mt-1">
              {formatSar(summary.totalPaidSoFar)}
            </p>
            <p className="text-xs text-ink-soft mt-0.5">In current open period</p>
          </CardContent>
        </Card>

        <Card className="border-line bg-surface">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              Active Drivers
            </p>
            <p className="text-2xl font-bold tabular-nums text-ink mt-1">{rows.length}</p>
            <p className="text-xs text-ink-soft mt-0.5">Across active &amp; leaving</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['payable', `Company Owes (${rows.filter((r) => r.runningBalance < -0.01).length})`],
              ['all', `All (${rows.length})`],
              ['driver_owes', `Driver Owes (${rows.filter((r) => r.runningBalance > 0.01).length})`],
              ['cleared', `Cleared (${rows.filter((r) => Math.abs(r.runningBalance) <= 0.01).length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setLimit(PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                tab === k
                  ? 'bg-navy text-white border-navy'
                  : 'border-line bg-surface text-ink-soft hover:bg-zinc-50 dark:hover:bg-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            placeholder="Find driver, code, plate, IBAN…"
            className="h-9 pl-9"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Payroll List Table */}
      <Card className="border-line bg-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas border-b border-line text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              <tr>
                <th className="py-3 px-3 w-10">
                  <button
                    type="button"
                    onClick={toggleAllVisible}
                    aria-label="Select all payable"
                    className="text-ink-soft hover:text-ink cursor-pointer"
                  >
                    {payableVisible.length > 0 &&
                    payableVisible.every((r) => selectedIds[r.driverId]) ? (
                      <CheckSquare className="h-4 w-4 text-navy dark:text-gold" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-3">Driver</th>
                <th className="py-3 px-3">Pay Terms</th>
                <th className="py-3 px-3 text-right">Earned Pay</th>
                <th className="py-3 px-3 text-right">Already Paid</th>
                <th className="py-3 px-3 text-right">Live Balance</th>
                <th className="py-3 px-3">Checks</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-ink-soft">
                    Loading live balances…
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-ink-soft">
                    No drivers match this filter.
                  </td>
                </tr>
              ) : (
                visible.map((r) => {
                  const owesDriver = r.runningBalance < -0.01;
                  const owesCompany = r.runningBalance > 0.01;
                  const hasBlockers = r.pendingHandoversCount > 0 || r.pendingExpensesCount > 0;
                  return (
                    <tr key={r.driverId} className="hover:bg-canvas/50">
                      <td className="py-3 px-3">
                        {owesDriver ? (
                          <input
                            type="checkbox"
                            checked={Boolean(selectedIds[r.driverId])}
                            onChange={(e) =>
                              setSelectedIds((prev) => ({
                                ...prev,
                                [r.driverId]: e.target.checked,
                              }))
                            }
                            aria-label={`Select ${r.name}`}
                            className="h-4 w-4 accent-navy rounded cursor-pointer"
                          />
                        ) : null}
                      </td>
                      <td className="py-3 px-3">
                        <Link
                          href={`/admin/drivers/${r.driverId}?tab=cash`}
                          className="font-semibold text-ink hover:underline"
                        >
                          {r.name}
                        </Link>
                        <p className="text-xs text-ink-soft">
                          {r.driverCode}
                          {r.vehiclePlate ? ` · ${r.vehiclePlate}` : ''}
                          {r.iban ? ` · IBAN …${r.iban.slice(-4)}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-ink-soft">{r.payTermsLabel}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium">
                        {formatSar(r.earnedPay)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-ink-soft">
                        {r.payoutsPaid > 0 ? formatSar(r.payoutsPaid) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold">
                        {owesDriver ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Pay {formatSar(-r.runningBalance)}
                          </span>
                        ) : owesCompany ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            Owes {formatSar(r.runningBalance)}
                          </span>
                        ) : (
                          <span className="text-ink-soft">SAR 0</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {hasBlockers ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-warning px-2 py-0.5 font-semibold">
                            <AlertTriangle className="h-3 w-3" />
                            {r.pendingHandoversCount > 0 ? `${r.pendingHandoversCount} handover` : ''}
                            {r.pendingHandoversCount > 0 && r.pendingExpensesCount > 0 ? ' · ' : ''}
                            {r.pendingExpensesCount > 0 ? `${r.pendingExpensesCount} expense` : ''}
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">Clear</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Button
                          size="sm"
                          variant={owesDriver ? 'default' : 'outline'}
                          onClick={() => openPayModal([r])}
                          className={
                            owesDriver
                              ? 'h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white'
                              : 'h-8 text-xs'
                          }
                        >
                          {owesDriver ? 'Pay' : 'Advance'}
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > visible.length && (
          <div className="p-3 border-t border-line text-center">
            <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              Show more ({filtered.length - visible.length} remaining)
            </Button>
          </div>
        )}
      </Card>

      {/* Single / Batch Pay Modal */}
      {payTargets && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div>
                <h2 className="text-base font-bold text-ink">
                  {payTargets.length === 1
                    ? `Pay ${payTargets[0].name}`
                    : `Batch Pay (${payTargets.length} Drivers)`}
                </h2>
                <p className="text-xs text-ink-soft">
                  Records payouts immediately and notifies subscribed drivers
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayTargets(null)}
                className="rounded-lg p-1.5 text-ink-soft hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPay} className="p-5 space-y-4">
              {payTargets.length === 1 ? (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Amount (SAR)</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    className="h-9"
                  />
                </label>
              ) : (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-line divide-y divide-line text-xs">
                  {payTargets.map((t) => (
                    <div key={t.driverId} className="flex justify-between px-3 py-2">
                      <span className="font-semibold">{t.name}</span>
                      <span className="tabular-nums font-bold text-emerald-700">
                        {formatSar(-t.runningBalance)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Type</span>
                  <select
                    value={payoutType}
                    onChange={(e) => setPayoutType(e.target.value as PayoutType)}
                    className="h-9 w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-sm"
                  >
                    <option value="salary">Salary</option>
                    <option value="commission">Commission</option>
                    <option value="advance">Advance</option>
                    <option value="reimbursement">Expense Refund</option>
                    <option value="final_clearance">Final Clearance</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink-soft">Date</span>
                  <Input
                    type="date"
                    max={riyadhToday()}
                    required
                    value={payoutDate}
                    onChange={(e) => setPayoutDate(e.target.value)}
                    className="h-9"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['bank_transfer', 'Bank Transfer'],
                    ['cash', 'Cash'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setMethod(val)}
                    className={`h-9 rounded-lg border text-xs font-semibold cursor-pointer ${
                      method === val
                        ? 'bg-navy text-white border-navy'
                        : 'border-line text-ink-soft'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Reference # (optional)"
                className="h-9"
              />
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes (optional)"
                className="h-9"
              />

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPayTargets(null)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  {submitting
                    ? 'Processing…'
                    : payTargets.length === 1
                      ? 'Confirm Payout'
                      : `Pay ${formatSar(payTargets.reduce((s, t) => s + -t.runningBalance, 0))}`}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
