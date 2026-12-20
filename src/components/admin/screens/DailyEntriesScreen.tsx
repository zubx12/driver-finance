'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Search, Eye, Receipt, Car, ImageIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ReceiptModal } from '@/components/admin/ReceiptModal';
import { EntryDetailModal } from '@/components/admin/EntryDetailModal';
import { FleetPaginationBar } from '@/components/admin/FleetPaginationBar';
import { formatSar } from '@/lib/format';
import type {
  DailyEntriesPageResult,
  DailyTransactionItem,
  DailyTrxType,
} from '@/lib/admin/adminPanelTypes';

const CACHE_TTL_MS = 30_000;
const pageCache = new Map<string, { at: number; result: DailyEntriesPageResult }>();

function cacheKey(filter: DailyTrxType, search: string, page: number, limit: number) {
  return `${filter}:${search}:${page}:${limit}`;
}

export default function AdminTransactionsPage({
  initialData,
}: {
  initialData?: DailyEntriesPageResult;
}) {
  const [filter, setFilter] = useState<DailyTrxType>('All');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(initialData?.page ?? 1);
  const [limit, setLimit] = useState(initialData?.limit ?? 10);
  const [transactions, setTransactions] = useState<DailyTransactionItem[]>(initialData?.data ?? []);
  const [loading, setLoading] = useState(!initialData);
  const [totalCount, setTotalCount] = useState(initialData?.total ?? 0);
  const [totalPages, setTotalPages] = useState(initialData?.totalPages ?? 1);
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [inspectLookup, setInspectLookup] = useState<{ type: 'ride' | 'expense'; id: string } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seededRef = useRef(Boolean(initialData));

  useEffect(() => {
    if (initialData) {
      const key = cacheKey('All', '', initialData.page, initialData.limit);
      if (!pageCache.has(key)) {
        pageCache.set(key, { at: Date.now(), result: initialData });
      }
    }
  }, [initialData]);

  useEffect(() => {
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [search]);

  const applyResult = useCallback((result: DailyEntriesPageResult) => {
    setTransactions(result.data ?? []);
    setTotalCount(result.total ?? 0);
    setTotalPages(result.totalPages ?? 1);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (seededRef.current && reloadTick === 0) {
      seededRef.current = false;
      return;
    }
    seededRef.current = false;

    const key = cacheKey(filter, debouncedSearch, page, limit);
    const controller = new AbortController();
    let active = true;

    async function load() {
      const hit = pageCache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        if (active) applyResult(hit.result);
        return;
      }
      const params = new URLSearchParams({
        filter,
        page: String(page),
        limit: String(limit),
      });
      if (debouncedSearch.trim()) {
        params.set('search', debouncedSearch.trim());
      }
      const res = await fetch(`/api/admin/daily-entries?${params.toString()}`, {
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'Failed to load daily entries');
      }
      const result = body as DailyEntriesPageResult;
      pageCache.set(key, { at: Date.now(), result });
      if (active) applyResult(result);
    }

    load().catch((err) => {
      if (!active || (err as Error).name === 'AbortError') return;
      setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [filter, debouncedSearch, page, limit, applyResult, reloadTick]);

  const changeFilter = (next: DailyTrxType) => {
    if (next === filter) return;
    if (!pageCache.get(cacheKey(next, debouncedSearch, 1, limit))) {
      setLoading(true);
    }
    setFilter(next);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    if (!pageCache.get(cacheKey(filter, debouncedSearch, nextPage, limit))) {
      setLoading(true);
    }
    setPage(nextPage);
  };

  const handleLimitChange = (nextLimit: number) => {
    if (nextLimit === limit) return;
    setLoading(true);
    setLimit(nextLimit);
    setPage(1);
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Daily Reports</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            All rides and expenses this month &middot; {totalCount.toLocaleString()} records
          </p>
        </div>
        <div className="flex gap-2">
          {(['All', 'Ride', 'Expense'] as DailyTrxType[]).map((f) => (
            <Button
              key={f}
              variant={filter === f ? 'default' : 'outline'}
              onClick={() => changeFilter(f)}
              className={filter === f ? 'bg-navy text-white' : ''}
            >
              {f}
            </Button>
          ))}
        </div>
      </header>

      <Card className="border-zinc-200 dark:border-zinc-800">
        <CardHeader className="py-4 px-6 border-b dark:border-zinc-800 flex flex-row items-center gap-4">
          <div className="relative flex-1 sm:w-72 sm:flex-none">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <Input
              placeholder="Search driver name..."
              className="pl-9 bg-zinc-50 dark:bg-zinc-900/50"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 text-center text-zinc-400 text-sm">Loading transactions...</div>
          ) : transactions.length === 0 ? (
            <div className="py-16 text-center text-zinc-400 text-sm">No transactions found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-zinc-500 uppercase bg-zinc-50 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-6 py-4 font-medium">Type</th>
                    <th className="px-6 py-4 font-medium">Details</th>
                    <th className="px-6 py-4 font-medium">Amount</th>
                    <th className="px-6 py-4 font-medium">Date</th>
                    <th className="px-6 py-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {transactions.map((trx) => (
                    <tr
                      key={trx.id}
                      className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30 transition-colors"
                    >
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div
                            className={`p-2 rounded-lg ${
                              trx.type === 'Ride'
                                ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400'
                                : 'bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400'
                            }`}
                          >
                            {trx.type === 'Ride' ? (
                              <Car className="h-4 w-4" />
                            ) : (
                              <Receipt className="h-4 w-4" />
                            )}
                          </div>
                          <div>
                            <div className="font-bold">{trx.id}</div>
                            <div className="text-xs text-zinc-500">{trx.type}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-medium">{trx.driverName}</div>
                        <div className="text-xs text-zinc-500 flex items-center gap-2">
                          {trx.vehiclePlate} &middot; {trx.detail}
                          {trx.receipt_image_url &&
                            !trx.receipt_image_url.endsWith('/admin-entry') && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setReceiptPath(trx.receipt_image_url!)}
                                className="h-6 px-2 text-[10px] gap-1"
                              >
                                <ImageIcon className="h-3 w-3" />
                                Receipt
                              </Button>
                            )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap font-bold">
                        {formatSar(trx.amount)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-zinc-500">{trx.date}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-lg text-xs"
                          onClick={() =>
                            setInspectLookup({
                              type: trx.type === 'Ride' ? 'ride' : 'expense',
                              id: trx.rawId,
                            })
                          }
                        >
                          <Eye className="h-3.5 w-3.5 mr-1.5" />
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalCount > 0 && (
            <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800">
              <FleetPaginationBar
                page={page}
                totalPages={totalPages}
                total={totalCount}
                limit={limit}
                noun="records"
                disabled={loading}
                onPageChange={handlePageChange}
                onLimitChange={handleLimitChange}
              />
            </div>
          )}
        </CardContent>
      </Card>
      <EntryDetailModal
        lookup={inspectLookup}
        onClose={() => setInspectLookup(null)}
        onSaved={() => {
          pageCache.clear();
          setLoading(true);
          setReloadTick((k) => k + 1);
        }}
        onOpenReceipt={(path) => {
          setInspectLookup(null);
          setReceiptPath(path);
        }}
      />
      <ReceiptModal path={receiptPath} onClose={() => setReceiptPath(null)} />
    </div>
  );
}
