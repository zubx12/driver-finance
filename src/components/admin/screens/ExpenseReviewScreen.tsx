'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle, CheckCircle2, Building2, Car, Undo2, Image as ImageIcon } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { refreshAdminCounts } from '@/lib/data/adminCounts';
import { ReceiptModal } from '@/components/admin/ReceiptModal';
import { FleetPaginationBar } from '@/components/admin/FleetPaginationBar';
import { formatAmount } from '@/lib/format';
import type {
  ExpenseReviewFilter,
  ExpenseReviewPageResult,
  ExpenseReviewRow,
  ExpenseReviewStatus,
  SlimVehicleOption,
} from '@/lib/admin/adminPanelTypes';

const FILTERS: { key: ExpenseReviewFilter; label: string }[] = [
  { key: 'unreviewed', label: 'To review' },
  { key: 'company_cost', label: 'Company cost' },
  { key: 'charged', label: 'Charged to vehicle' },
  { key: 'all', label: 'All' },
];

const fmt = formatAmount;
const vehicleLabel = (v?: SlimVehicleOption) =>
  v ? `${v.make} ${v.model} (${v.plate_number})` : 'Unknown vehicle';

const CACHE_TTL_MS = 30_000;
const pageCache = new Map<string, { at: number; result: ExpenseReviewPageResult }>();
let cachedVehicles: SlimVehicleOption[] | null = null;

function cacheKey(filter: ExpenseReviewFilter, page: number, limit: number) {
  return `${filter}:${page}:${limit}`;
}

export default function ExpenseReviewPage({
  initialData,
}: {
  initialData?: ExpenseReviewPageResult;
}) {
  const [filter, setFilter] = useState<ExpenseReviewFilter>('unreviewed');
  const [page, setPage] = useState(initialData?.page ?? 1);
  const [limit, setLimit] = useState(initialData?.limit ?? 10);
  const [rows, setRows] = useState<ExpenseReviewRow[]>(initialData?.data ?? []);
  const [total, setTotal] = useState(initialData?.total ?? 0);
  const [totalAmount, setTotalAmount] = useState(initialData?.totalAmount ?? 0);
  const [totalPages, setTotalPages] = useState(initialData?.totalPages ?? 1);
  const [vehicles, setVehicles] = useState<SlimVehicleOption[]>(
    initialData?.vehicles ?? cachedVehicles ?? []
  );
  const [chosenVehicle, setChosenVehicle] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(!initialData);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [receiptPath, setReceiptPath] = useState<string | null>(null);

  const seededRef = useRef(Boolean(initialData));

  const applyResult = useCallback((result: ExpenseReviewPageResult) => {
    setRows(result.data);
    setTotal(result.total);
    setTotalAmount(result.totalAmount);
    setTotalPages(result.totalPages);
    if (result.vehicles && result.vehicles.length > 0) {
      cachedVehicles = result.vehicles;
      setVehicles(result.vehicles);
    }
    setError(null);
    setLoading(false);
  }, []);

  const fetchFromServer = useCallback(
    async (
      f: ExpenseReviewFilter,
      p: number,
      l: number,
      opts?: { signal?: AbortSignal; force?: boolean }
    ) => {
      const key = cacheKey(f, p, l);
      if (!opts?.force) {
        const hit = pageCache.get(key);
        if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
          applyResult(hit.result);
          return;
        }
      }
      const params = new URLSearchParams({
        tab: 'expenses',
        filter: f,
        page: String(p),
        limit: String(l),
      });
      if (!cachedVehicles) {
        params.set('includeVehicles', '1');
      }
      const res = await fetch(`/api/admin/inbox?${params.toString()}`, {
        signal: opts?.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'Failed to load expenses');
      }
      const result = body as ExpenseReviewPageResult;
      pageCache.set(key, { at: Date.now(), result });
      applyResult(result);
    },
    [applyResult]
  );

  useEffect(() => {
    if (initialData) {
      if (initialData.vehicles && initialData.vehicles.length > 0) {
        cachedVehicles = initialData.vehicles;
      }
      const key = cacheKey('unreviewed', initialData.page, initialData.limit);
      if (!pageCache.has(key)) {
        pageCache.set(key, { at: Date.now(), result: initialData });
      }
    }
  }, [initialData]);

  useEffect(() => {
    if (seededRef.current) {
      seededRef.current = false;
      return;
    }
    const controller = new AbortController();
    fetchFromServer(filter, page, limit, { signal: controller.signal }).catch((err) => {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load expenses');
      setLoading(false);
    });
    return () => controller.abort();
  }, [filter, page, limit, fetchFromServer]);

  const changeFilter = (f: ExpenseReviewFilter) => {
    if (f === filter) return;
    const hit = pageCache.get(cacheKey(f, 1, limit));
    if (!hit) setLoading(true);
    setPage(1);
    setFilter(f);
  };

  const handlePageChange = (nextPage: number) => {
    const hit = pageCache.get(cacheKey(filter, nextPage, limit));
    if (!hit) setLoading(true);
    setPage(nextPage);
  };

  const handleLimitChange = (nextLimit: number) => {
    if (nextLimit === limit) return;
    setLoading(true);
    setLimit(nextLimit);
    setPage(1);
  };

  const decide = async (row: ExpenseReviewRow, decision: ExpenseReviewStatus) => {
    const vehicleId =
      decision === 'charged'
        ? chosenVehicle[row.id] ?? row.drivers?.vehicle_id ?? ''
        : null;
    if (decision === 'charged' && !vehicleId) {
      setError('Choose the vehicle to charge this expense to.');
      return;
    }
    setBusy(row.id);
    setError(null);
    setNotice(null);
    const { error: err } = await createClient().rpc('review_unallocated_expense', {
      p_expense_id: row.id,
      p_decision: decision,
      p_vehicle_id: vehicleId,
    });
    setBusy(null);
    if (err) {
      setError(err.message);
      return;
    }
    pageCache.clear();
    refreshAdminCounts();
    setNotice(
      decision === 'charged'
        ? `SAR ${fmt(Number(row.amount))} charged to ${vehicleLabel(
            vehicles.find((v) => v.id === vehicleId)
          )}.`
        : decision === 'company_cost'
        ? `SAR ${fmt(Number(row.amount))} kept as a company cost.`
        : 'Decision undone; the expense is back in the review list.'
    );
    setLoading(true);
    await fetchFromServer(filter, page, limit, { force: true }).catch((e) => {
      setError(e instanceof Error ? e.message : 'Failed to refresh expenses');
      setLoading(false);
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Expense Review</h1>
        <p className="text-zinc-500 dark:text-zinc-400">
          Expenses drivers filed as <strong>Driver</strong> or <strong>Company</strong>. They do not reduce any payout until you charge them to a vehicle.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? 'default' : 'outline'}
            className="rounded-lg"
            onClick={() => changeFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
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

      {loading ? (
        <div className="text-center text-zinc-400 py-12 text-sm">Loading expenses...</div>
      ) : rows.length === 0 ? (
        <div className="text-center text-zinc-400 py-12 text-sm">
          {filter === 'unreviewed'
            ? 'Nothing to review. All driver and company expenses have a decision.'
            : 'No expenses in this list.'}
        </div>
      ) : (
        <>
          <div className="text-sm text-zinc-500">
            {total} expense{total === 1 ? '' : 's'} · SAR {fmt(totalAmount)} on this page
          </div>
          <div className="space-y-3">
            {rows.map((row) => {
              const selected =
                chosenVehicle[row.id] ??
                row.charged_vehicle_id ??
                row.drivers?.vehicle_id ??
                '';
              return (
                <Card key={row.id} className="border-zinc-200 dark:border-zinc-800 rounded-xl">
                  <CardContent className="p-4 flex flex-col md:flex-row md:items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold">SAR {fmt(Number(row.amount))}</span>
                        <span className="text-[10px] font-bold uppercase bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-500">
                          {row.allocation}
                        </span>
                        <span className="text-sm text-zinc-600 dark:text-zinc-300">
                          {row.category}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-500 mt-1">
                        {row.expense_date} · {row.drivers?.name ?? 'Unknown driver'}
                        {row.description && <> · {row.description}</>}
                      </div>
                      {row.review_status !== 'unreviewed' && (
                        <div className="text-xs mt-1 font-medium text-navy dark:text-gold">
                          {row.review_status === 'company_cost'
                            ? 'Kept as a company cost'
                            : `Charged to ${vehicleLabel(
                                vehicles.find((v) => v.id === row.charged_vehicle_id)
                              )}`}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {row.receipt_image_url &&
                        !row.receipt_image_url.endsWith('/admin-entry') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="gap-1 text-xs"
                            onClick={() => setReceiptPath(row.receipt_image_url)}
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            Receipt
                          </Button>
                        )}
                      {row.review_status === 'unreviewed' ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1 text-xs rounded-lg"
                            disabled={busy === row.id}
                            onClick={() => decide(row, 'company_cost')}
                          >
                            <Building2 className="h-3.5 w-3.5" />
                            Company cost
                          </Button>
                          <select
                            aria-label="Vehicle to charge"
                            value={selected}
                            onChange={(e) =>
                              setChosenVehicle((prev) => ({ ...prev, [row.id]: e.target.value }))
                            }
                            className="h-8 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-xs max-w-[12rem]"
                          >
                            <option value="">Choose vehicle…</option>
                            {vehicles.map((v) => (
                              <option key={v.id} value={v.id}>
                                {vehicleLabel(v)}
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            className="gap-1 text-xs rounded-lg bg-navy hover:bg-navy-deep text-white"
                            disabled={busy === row.id || !selected}
                            onClick={() => decide(row, 'charged')}
                          >
                            <Car className="h-3.5 w-3.5" />
                            Charge
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1 text-xs rounded-lg"
                          disabled={busy === row.id}
                          onClick={() => decide(row, 'unreviewed')}
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Undo
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <FleetPaginationBar
            page={page}
            totalPages={totalPages}
            total={total}
            limit={limit}
            noun="expenses"
            disabled={loading}
            onPageChange={handlePageChange}
            onLimitChange={handleLimitChange}
          />
        </>
      )}
      <ReceiptModal path={receiptPath} onClose={() => setReceiptPath(null)} />
    </div>
  );
}
