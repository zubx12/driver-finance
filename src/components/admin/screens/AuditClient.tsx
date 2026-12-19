'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ShieldCheck, AlertCircle } from 'lucide-react';
import { AUDIT_TABLES, AuditEntry, type AuditRow } from '@/components/admin/AuditEntry';
import { FleetPaginationBar } from '@/components/admin/FleetPaginationBar';

const TABLES = [{ value: '', label: 'Everything' }, ...AUDIT_TABLES];
const CACHE_TTL_MS = 30_000;

export interface AuditPageData {
  rows: AuditRow[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface Filters {
  table: string;
  record: string;
  from: string;
  to: string;
  page: number;
  limit: number;
}

const pageCache = new Map<string, { at: number; result: AuditPageData }>();

function cacheKey(f: Filters) {
  return `${f.table}:${f.record}:${f.from}:${f.to}:${f.page}:${f.limit}`;
}

export function AuditClient({
  initialData,
  initialTable = '',
  initialRecord = '',
}: {
  initialData?: AuditPageData;
  initialTable?: string;
  initialRecord?: string;
}) {
  const [filters, setFilters] = useState<Filters>({
    table: initialTable,
    record: initialRecord,
    from: '',
    to: '',
    page: initialData?.page ?? 1,
    limit: initialData?.limit ?? 10,
  });
  const [rows, setRows] = useState<AuditRow[]>(initialData?.rows ?? []);
  const [total, setTotal] = useState(initialData?.total ?? 0);
  const [totalPages, setTotalPages] = useState(initialData?.totalPages ?? 1);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);

  const seededRef = useRef(Boolean(initialData));

  const applyResult = useCallback((result: AuditPageData) => {
    setRows(result.rows ?? []);
    setTotal(result.total ?? 0);
    setTotalPages(result.totalPages ?? 1);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (initialData) {
      const key = cacheKey({
        table: initialTable,
        record: initialRecord,
        from: '',
        to: '',
        page: initialData.page,
        limit: initialData.limit,
      });
      if (!pageCache.has(key)) {
        pageCache.set(key, { at: Date.now(), result: initialData });
      }
    }
  }, [initialData, initialTable, initialRecord]);

  useEffect(() => {
    if (seededRef.current) {
      seededRef.current = false;
      return;
    }

    const key = cacheKey(filters);
    const controller = new AbortController();
    let active = true;

    async function load() {
      const hit = pageCache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        if (active) applyResult(hit.result);
        return;
      }
      const params = new URLSearchParams({
        page: String(filters.page),
        limit: String(filters.limit),
      });
      if (filters.table) params.set('table', filters.table);
      if (filters.record) params.set('record', filters.record);
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);

      const res = await fetch(`/api/admin/audit?${params.toString()}`, {
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.message ?? 'Failed to load audit log');
      }
      const result = body as AuditPageData;
      pageCache.set(key, { at: Date.now(), result });
      if (active) applyResult(result);
    }

    load().catch((err) => {
      if (!active || (err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load audit log');
      setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, applyResult]);

  const update = (patch: Partial<Filters>) => {
    const next: Filters = { ...filters, page: 1, ...patch };
    if (!pageCache.get(cacheKey(next))) {
      setLoading(true);
    }
    setFilters(next);
  };

  const handlePageChange = (nextPage: number) => {
    const next = { ...filters, page: nextPage };
    if (!pageCache.get(cacheKey(next))) {
      setLoading(true);
    }
    setFilters(next);
  };

  const handleLimitChange = (nextLimit: number) => {
    if (nextLimit === filters.limit) return;
    setLoading(true);
    setFilters((prev) => ({ ...prev, limit: nextLimit, page: 1 }));
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <header className="flex items-start gap-3">
        <div className="bg-emerald-100 dark:bg-emerald-900/30 p-2 rounded-lg mt-1">
          <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Audit Log</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            Every change to money and account data: who, when, and what changed. Entries cannot be edited or deleted.
          </p>
        </div>
      </header>

      <Card className="border-zinc-200 dark:border-zinc-800 rounded-xl">
        <CardContent className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-zinc-500 space-y-1">
            <span>Show</span>
            <select
              value={filters.table}
              onChange={(e) => update({ table: e.target.value })}
              className="h-9 w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-sm font-normal text-zinc-900 dark:text-zinc-100"
            >
              {TABLES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-zinc-500 space-y-1">
            <span>From</span>
            <Input
              type="date"
              value={filters.from}
              onChange={(e) => update({ from: e.target.value })}
              className="h-9"
            />
          </label>
          <label className="text-xs font-semibold text-zinc-500 space-y-1">
            <span>To</span>
            <Input
              type="date"
              value={filters.to}
              onChange={(e) => update({ to: e.target.value })}
              className="h-9"
            />
          </label>
          <label className="text-xs font-semibold text-zinc-500 space-y-1">
            <span>One record (id)</span>
            <Input
              defaultValue={filters.record}
              placeholder="Paste a ride/expense id"
              onChange={(e) => {
                const v = e.target.value.trim();
                if (v === '' || /^[0-9a-f-]{36}$/i.test(v)) update({ record: v });
              }}
              className="h-9 text-xs"
            />
          </label>
        </CardContent>
      </Card>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 dark:bg-red-950/20 dark:border-red-800 rounded-xl flex items-center gap-3 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-center text-zinc-400 py-12 text-sm">Loading audit log...</div>
      ) : rows.length === 0 ? (
        <div className="text-center text-zinc-400 py-12 text-sm">
          No changes match these filters.
        </div>
      ) : (
        <>
          <div className="text-sm text-zinc-500">
            {total} change{total === 1 ? '' : 's'}
          </div>
          <div className="space-y-2">
            {rows.map((row) => (
              <AuditEntry
                key={row.id}
                row={row}
                onRecordClick={(record) => update({ record, table: '' })}
              />
            ))}
          </div>
          <FleetPaginationBar
            page={filters.page}
            totalPages={totalPages}
            total={total}
            limit={filters.limit}
            noun="changes"
            disabled={loading}
            onPageChange={handlePageChange}
            onLimitChange={handleLimitChange}
          />
        </>
      )}
    </div>
  );
}
