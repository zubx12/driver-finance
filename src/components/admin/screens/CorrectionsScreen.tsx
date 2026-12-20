'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { refreshAdminCounts } from '@/lib/data/adminCounts';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CheckCircle2, XCircle, Clock, Radio, AlertCircle, History } from 'lucide-react';
import { formatAmount } from '@/lib/format';
import { FleetPaginationBar } from '@/components/admin/FleetPaginationBar';
import type {
  CorrectionEntry,
  CorrectionPaidPeriod,
  CorrectionRequestRow,
  CorrectionsDataResult,
} from '@/lib/admin/adminPanelTypes';

interface Draft {
  amount: string;
  date: string;
  note: string;
}

const fmt = formatAmount;
const CACHE_TTL_MS = 30_000;
const pageCache = new Map<string, { at: number; result: CorrectionsDataResult }>();

function cacheKey(page: number, limit: number) {
  return `${page}:${limit}`;
}

export default function AdminCorrectionsPage({
  initialData,
}: {
  initialData?: CorrectionsDataResult;
}) {
  const [page, setPage] = useState(initialData?.page ?? 1);
  const [limit, setLimit] = useState(initialData?.limit ?? 10);
  const [requests, setRequests] = useState<CorrectionRequestRow[]>(initialData?.requests ?? []);
  const [entries, setEntries] = useState<Record<string, CorrectionEntry>>(initialData?.entries ?? {});
  const [paid, setPaid] = useState<CorrectionPaidPeriod[]>(initialData?.paid ?? []);
  const [resolvedTotal, setResolvedTotal] = useState(initialData?.resolvedTotal ?? 0);
  const [totalPages, setTotalPages] = useState(initialData?.totalPages ?? 1);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const seededRef = useRef(Boolean(initialData));

  const applyResult = useCallback((r: CorrectionsDataResult) => {
    setRequests(r.requests ?? []);
    setEntries(r.entries ?? {});
    setPaid(r.paid ?? []);
    setResolvedTotal(r.resolvedTotal ?? 0);
    setTotalPages(r.totalPages ?? 1);
    setError(null);
    setIsLoading(false);
  }, []);

  const fetchFromServer = useCallback(
    async (p: number, l: number, opts?: { signal?: AbortSignal; force?: boolean }) => {
      const key = cacheKey(p, l);
      if (!opts?.force) {
        const hit = pageCache.get(key);
        if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
          applyResult(hit.result);
          return;
        }
      }
      const params = new URLSearchParams({
        tab: 'corrections',
        page: String(p),
        limit: String(l),
      });
      const res = await fetch(`/api/admin/inbox?${params.toString()}`, {
        signal: opts?.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'Failed to load correction requests');
      }
      const result = body as CorrectionsDataResult;
      pageCache.set(key, { at: Date.now(), result });
      applyResult(result);
    },
    [applyResult]
  );

  useEffect(() => {
    if (initialData) {
      const key = cacheKey(initialData.page, initialData.limit);
      if (!pageCache.has(key)) {
        pageCache.set(key, { at: Date.now(), result: initialData });
      }
    }
  }, [initialData]);

  useEffect(() => {
    if (seededRef.current) {
      seededRef.current = false;
    } else {
      const controller = new AbortController();
      fetchFromServer(page, limit, { signal: controller.signal }).catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load corrections');
        setIsLoading(false);
      });
      return () => controller.abort();
    }
  }, [page, limit, fetchFromServer]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel('admin-corrections-queue')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correction_requests' },
        () => {
          pageCache.clear();
          void fetchFromServer(page, limit, { force: true }).catch(() => {});
        }
      )
      .subscribe((s) => setIsConnected(s === 'SUBSCRIBED'));

    return () => {
      supabase.removeChannel(channel);
    };
  }, [page, limit, fetchFromServer]);

  const isPaidMonth = (entry: CorrectionEntry | undefined) =>
    !!entry?.vehicleId &&
    paid.some(
      (p) =>
        p.vehicle_id === entry.vehicleId &&
        entry.date >= p.period_start &&
        entry.date <= p.period_end
    );

  const draftFor = (req: CorrectionRequestRow): Draft => {
    const entry = entries[req.record_id];
    return (
      drafts[req.id] ?? {
        amount: entry ? String(entry.amount) : '',
        date: entry?.date ?? '',
        note: '',
      }
    );
  };
  const setDraft = (req: CorrectionRequestRow, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [req.id]: { ...draftFor(req), ...patch } }));

  const handlePageChange = (nextPage: number) => {
    const hit = pageCache.get(cacheKey(nextPage, limit));
    if (!hit) setIsLoading(true);
    setPage(nextPage);
  };

  const handleLimitChange = (nextLimit: number) => {
    if (nextLimit === limit) return;
    setIsLoading(true);
    setLimit(nextLimit);
    setPage(1);
  };

  async function approve(req: CorrectionRequestRow) {
    const entry = entries[req.record_id];
    const d = draftFor(req);
    const amount = Number(d.amount);
    if (!entry) {
      setError('The entry for this request could not be loaded.');
      return;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      setError('Enter a valid corrected amount.');
      return;
    }

    setBusy(req.id);
    setError(null);
    setNotice(null);
    const { data, error: err } = await createClient().rpc('apply_correction', {
      p_request_id: req.id,
      p_amount: amount !== entry.amount ? amount : null,
      p_date: d.date && d.date !== entry.date ? d.date : null,
      p_note: d.note || null,
    });
    setBusy(null);
    if (err) {
      setError(err.message);
      return;
    }
    pageCache.clear();
    refreshAdminCounts();
    setNotice(
      data === 'adjusted'
        ? `${req.drivers?.name ?? 'Driver'}: correction recorded as an adjustment on this month's payout (the paid month is unchanged).`
        : `${req.drivers?.name ?? 'Driver'}: entry corrected.`
    );
    await fetchFromServer(page, limit, { force: true }).catch(() => {});
  }

  async function reject(req: CorrectionRequestRow) {
    setBusy(req.id);
    setError(null);
    setNotice(null);
    const { error: err } = await createClient().rpc('reject_correction', {
      p_request_id: req.id,
      p_note: draftFor(req).note || null,
    });
    setBusy(null);
    if (err) {
      setError(err.message);
      return;
    }
    pageCache.clear();
    refreshAdminCounts();
    await fetchFromServer(page, limit, { force: true }).catch(() => {});
  }

  const pending = requests.filter((r) => r.status === 'pending');
  const resolved = requests.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Correction Requests</h1>
          <p className="text-sm text-zinc-500 mt-1">
            Approving a request applies the correction. Every change is recorded in the audit log.
          </p>
        </div>
        <div
          className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full ${
            isConnected
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
              : 'bg-zinc-100 text-zinc-500'
          }`}
        >
          <Radio className="h-3 w-3" />
          {isConnected ? 'Live' : 'Connecting…'}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-800 rounded-xl flex items-center gap-3 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500 mb-3 flex items-center gap-2">
          <Clock className="h-4 w-4" /> Pending ({pending.length})
        </h2>
        {isLoading ? (
          <p className="text-sm text-zinc-400">Loading…</p>
        ) : pending.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-zinc-400">
              No pending requests.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {pending.map((req) => {
              const entry = entries[req.record_id];
              const paidMonth = isPaidMonth(entry);
              const d = draftFor(req);
              return (
                <Card key={req.id} className="border-amber-200 dark:border-amber-900/50">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-sm">
                          {req.drivers?.name ?? 'Unknown driver'}
                        </CardTitle>
                        <CardDescription className="text-xs mt-0.5">
                          {entry ? (
                            <>
                              {entry.detail} · {entry.date} · SAR {fmt(entry.amount)}
                            </>
                          ) : (
                            <>This {req.record_type} could not be loaded (it may have been deleted).</>
                          )}
                          {' · '}requested {new Date(req.created_at).toLocaleString('en-SA')}
                        </CardDescription>
                      </div>
                      <Link
                        href={`/admin/audit?record=${req.record_id}`}
                        className="text-xs text-navy dark:text-gold hover:underline flex items-center gap-1 shrink-0"
                      >
                        <History className="h-3 w-3" />
                        History
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-900 rounded-lg p-3 italic">
                      &ldquo;{req.reason}&rdquo;
                    </p>
                    {paidMonth && (
                      <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 rounded-lg p-2">
                        This entry is in a month that has already been paid. Only the amount can be corrected; the difference will be added to this month&apos;s payout as an adjustment.
                      </p>
                    )}
                    {entry && (
                      <div className="grid gap-2 sm:grid-cols-3">
                        <label className="text-xs font-semibold text-zinc-500 space-y-1">
                          <span>Corrected amount (SAR)</span>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={d.amount}
                            onChange={(e) => setDraft(req, { amount: e.target.value })}
                            className="h-9"
                          />
                        </label>
                        <label className="text-xs font-semibold text-zinc-500 space-y-1">
                          <span>Corrected date</span>
                          <Input
                            type="date"
                            value={d.date}
                            disabled={paidMonth}
                            onChange={(e) => setDraft(req, { date: e.target.value })}
                            className="h-9"
                          />
                        </label>
                        <label className="text-xs font-semibold text-zinc-500 space-y-1">
                          <span>Note to driver (optional)</span>
                          <Input
                            value={d.note}
                            onChange={(e) => setDraft(req, { note: e.target.value })}
                            className="h-9"
                          />
                        </label>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy === req.id || !entry}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => approve(req)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                        {busy === req.id ? 'Applying…' : 'Apply correction'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === req.id}
                        className="border-red-200 text-red-600 hover:bg-red-50"
                        onClick={() => reject(req)}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1.5" />
                        Reject
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {resolvedTotal > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
            Resolved ({resolvedTotal})
          </h2>
          <div className="space-y-2">
            {resolved.map((req) => (
              <Card key={req.id} className="opacity-80">
                <CardContent className="py-3 flex items-start gap-3">
                  {req.status === 'approved' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0 text-sm">
                    <span className="font-medium">{req.drivers?.name ?? 'Unknown driver'}</span>
                    <span className="text-zinc-400 mx-1.5">·</span>
                    <span className="text-zinc-500">{req.record_type}</span>
                    <span className="text-zinc-400 mx-1.5">·</span>
                    <span className="text-zinc-600 dark:text-zinc-300">
                      {req.resolution === 'edited' && 'Entry corrected'}
                      {req.resolution === 'adjusted' && 'Adjustment added to the current payout'}
                      {(req.resolution === 'rejected' ||
                        (!req.resolution && req.status === 'rejected')) &&
                        'Rejected'}
                      {!req.resolution &&
                        req.status === 'approved' &&
                        'Approved (before corrections were applied automatically)'}
                    </span>
                    {req.applied_values && (
                      <span className="text-zinc-500">
                        {' '}
                        · SAR {fmt(req.applied_values.amount_before)} →{' '}
                        {fmt(req.applied_values.amount_after)}
                        {req.applied_values.date_before !== req.applied_values.date_after && (
                          <>
                            {' '}
                            · {req.applied_values.date_before} → {req.applied_values.date_after}
                          </>
                        )}
                      </span>
                    )}
                    {req.admin_note && (
                      <p className="text-xs text-zinc-500 mt-0.5">Note: {req.admin_note}</p>
                    )}
                  </div>
                  <Link
                    href={`/admin/audit?record=${req.record_id}`}
                    className="text-xs text-navy dark:text-gold hover:underline shrink-0"
                  >
                    History
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
          <FleetPaginationBar
            page={page}
            totalPages={totalPages}
            total={resolvedTotal}
            limit={limit}
            noun="resolved requests"
            disabled={isLoading}
            onPageChange={handlePageChange}
            onLimitChange={handleLimitChange}
          />
        </section>
      )}
    </div>
  );
}
