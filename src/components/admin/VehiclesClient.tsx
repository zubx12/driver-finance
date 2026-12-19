'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { Car, FileText, Plus, Search, Settings, X, RefreshCw, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { formatSar } from '@/lib/format';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';
import { FleetPaginationBar } from '@/components/admin/FleetPaginationBar';
import { DeleteEntityModal } from '@/components/admin/DeleteEntityModal';
import type { VehiclesPageResult } from '@/lib/admin/fleetQueries';

type VehicleFilter = 'all' | 'Active' | 'Unassigned' | 'Inactive';
const VEHICLE_FILTERS: { key: VehicleFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'Active', label: 'Active' },
  { key: 'Unassigned', label: 'Unassigned' },
  { key: 'Inactive', label: 'Inactive' },
];

const CACHE_TTL_MS = 30_000;
const vehiclesCache = new Map<string, { res: VehiclesPageResult; ts: number }>();

const makeKey = (page: number, limit: number, search: string, status: VehicleFilter) =>
  `${page}:${limit}:${search}:${status}`;

export function VehiclesClient({ initialData }: { initialData: VehiclesPageResult | null }) {
  const initialLimit = initialData?.limit ?? 10;
  const initialKey = makeKey(1, initialLimit, '', 'all');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VehicleFilter>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(initialLimit);
  const [reloadTick, setReloadTick] = useState(0);

  const queryKey = makeKey(page, limit, debouncedSearch, statusFilter);

  const [listState, setListState] = useState<{
    key: string;
    vehicles: VehiclesPageResult['data'];
    total: number;
    totalPages: number;
    error: string | null;
  }>(() =>
    initialData
      ? {
          key: initialKey,
          vehicles: initialData.data,
          total: initialData.total,
          totalPages: initialData.totalPages,
          error: null,
        }
      : { key: '', vehicles: [], total: 0, totalPages: 1, error: null }
  );

  const loading = listState.key !== queryKey;
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    plate: string;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return;
    const t = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 150);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  const loadVehicles = useCallback(() => {
    vehiclesCache.clear();
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (initialData) {
      vehiclesCache.set(initialKey, { res: initialData, ts: Date.now() });
    }
  }, [initialData, initialKey]);

  useEffect(() => {
    if (reloadTick === 0 && listState.key === queryKey) return;

    const cached = vehiclesCache.get(queryKey);
    const cacheValid = reloadTick === 0 && cached && Date.now() - cached.ts < CACHE_TTL_MS;

    if (cacheValid) {
      if (listState.key === queryKey) return;
      const t = setTimeout(() => {
        setListState({
          key: queryKey,
          vehicles: cached.res.data,
          total: cached.res.total,
          totalPages: cached.res.totalPages,
          error: null,
        });
      }, 0);
      return () => clearTimeout(t);
    }

    const controller = new AbortController();
    const key = queryKey;
    const params = new URLSearchParams({
      paginated: '1',
      page: String(page),
      limit: String(limit),
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (statusFilter !== 'all') params.set('status', statusFilter);

    fetch(`/api/admin/vehicles-list-full?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | (VehiclesPageResult & { message?: string })
          | null;
        if (!res.ok || !json) {
          throw new Error(json?.message || 'Could not load vehicles.');
        }
        return json;
      })
      .then((json) => {
        const normalized: VehiclesPageResult = {
          data: Array.isArray(json.data) ? json.data : [],
          total: json.total ?? 0,
          page: json.page ?? page,
          limit: json.limit ?? limit,
          totalPages: json.totalPages ?? 1,
        };
        vehiclesCache.set(key, { res: normalized, ts: Date.now() });
        setListState({
          key,
          vehicles: normalized.data,
          total: normalized.total,
          totalPages: normalized.totalPages,
          error: null,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Could not load vehicles.';
        setListState((prev) => ({
          ...prev,
          key,
          error: msg,
        }));
        toast.error(msg);
      });

    return () => {
      controller.abort();
    };
  }, [queryKey, page, limit, debouncedSearch, statusFilter, reloadTick, listState.key, toast]);

  const handleSubmit = async () => {
    if (!make.trim() || !model.trim() || !year.trim() || !plateNumber.trim()) {
      setCreateError('Please fill in Make, Model, Year, and Plate Number.');
      return;
    }

    setIsSaving(true);
    setCreateError(null);
    try {
      const res = await fetch('/api/admin/create-vehicle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          make: make.trim(),
          model: model.trim(),
          year: year.trim(),
          plate_number: plateNumber.trim().toUpperCase(),
        }),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Could not create vehicle.'));
      }

      toast.success(`Vehicle ${make.trim()} ${model.trim()} (${plateNumber.trim().toUpperCase()}) added`);
      setMake('');
      setModel('');
      setYear('');
      setPlateNumber('');
      setDialogOpen(false);
      loadVehicles();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create vehicle.';
      setCreateError(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const vehicles = listState.vehicles;
  const total = listState.total;
  const totalPages = listState.totalPages;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Vehicles</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            Manage company vehicles, driver assignments, and pay terms. · {total} total
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger className="inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium focus-visible:outline-none focus-visible:ring-1 disabled:pointer-events-none disabled:opacity-50 bg-navy text-white shadow-sm hover:bg-navy-deep h-10 px-4 py-2 rounded-xl cursor-pointer">
            <Plus className="h-5 w-5" strokeWidth={1.75} />
            Add Vehicle
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Vehicle</DialogTitle>
              <DialogDescription>
                Create a new vehicle. You can assign a driver and pay terms later.
              </DialogDescription>
            </DialogHeader>
            <div className="px-6 pb-2 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Make</label>
                  <input
                    type="text"
                    value={make}
                    onChange={(e) => setMake(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
                    placeholder="e.g. Toyota"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Model</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
                    placeholder="e.g. Hiace"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Year</label>
                  <input
                    type="number"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
                    placeholder="e.g. 2024"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Plate Number</label>
                  <input
                    type="text"
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
                    placeholder="e.g. ABC 1234"
                  />
                </div>
              </div>
              {createError && (
                <p role="alert" className="text-xs text-red-600 font-medium">
                  {createError}
                </p>
              )}
            </div>
            <DialogFooter className="border-t border-zinc-100 dark:border-zinc-800">
              <DialogClose className="inline-flex items-center justify-center whitespace-nowrap text-sm font-medium border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 h-10 px-5 rounded-xl">
                Cancel
              </DialogClose>
              <button
                disabled={isSaving}
                onClick={handleSubmit}
                className="inline-flex items-center justify-center whitespace-nowrap text-sm font-medium bg-navy text-white shadow-sm hover:bg-navy-deep h-10 px-5 rounded-xl disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Vehicle'}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <Card className="border-zinc-200 dark:border-zinc-800">
        <CardHeader className="py-4 px-5 border-b border-line">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
              <Input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search plate, make, model, or driver… (/)"
                className="pl-9 pr-8 bg-zinc-50 dark:bg-zinc-900/50"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1" role="group" aria-label="Vehicle filter">
              {VEHICLE_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={statusFilter === f.key}
                  onClick={() => {
                    if (f.key !== statusFilter) {
                      setStatusFilter(f.key);
                      setPage(1);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    statusFilter === f.key
                      ? 'bg-navy text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {listState.error && (
            <div className="flex items-center justify-between gap-3 bg-danger/10 border-b border-danger/20 px-5 py-3 text-xs text-danger">
              <span>{listState.error}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={() => {
                  vehiclesCache.delete(queryKey);
                  setReloadTick((t) => t + 1);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-zinc-500 uppercase bg-zinc-50 dark:bg-zinc-900/50 dark:text-zinc-400">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Vehicle</th>
                  <th className="px-5 py-3.5 font-medium">Plate</th>
                  <th className="px-5 py-3.5 font-medium">Assigned Driver</th>
                  <th className="px-5 py-3.5 font-medium">Pay Terms</th>
                  <th className="px-5 py-3.5 font-medium">Status</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody
                className={`divide-y divide-zinc-200 dark:divide-zinc-800 ${
                  loading && vehicles.length > 0 ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                {loading && vehicles.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-zinc-400 text-sm">
                      Loading vehicles...
                    </td>
                  </tr>
                )}
                {!loading && !listState.error && vehicles.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-zinc-400 text-sm">
                      {debouncedSearch
                        ? 'No vehicles match your search.'
                        : 'No vehicles found in this view.'}
                    </td>
                  </tr>
                )}
                {vehicles.map((v) => {
                  const comp = v.driver_compensation?.[0];
                  const active = v.status?.toLowerCase() === 'active';
                  const currentDriver = v.drivers?.[0] ?? null;

                  return (
                    <tr
                      key={v.id}
                      className="hover:bg-zinc-50/60 dark:hover:bg-zinc-900/30 transition-colors"
                    >
                      <td className="px-5 py-3.5 font-medium">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                            <Car className="h-4 w-4 text-navy dark:text-gold" />
                          </div>
                          <div>
                            <Link
                              href={`/admin/vehicles/${v.id}`}
                              className="font-semibold text-navy dark:text-gold hover:underline"
                            >
                              {v.make} {v.model}
                            </Link>
                            <span className="ml-2 text-xs text-zinc-400 tabular-nums">
                              {v.year}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap font-semibold text-ink tabular-nums">
                        {v.plate_number}
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {currentDriver ? (
                          <Link
                            href={`/admin/drivers/${currentDriver.id}`}
                            className="font-medium text-ink hover:text-navy dark:hover:text-gold hover:underline"
                          >
                            {currentDriver.name}
                            {currentDriver.username && (
                              <span className="ml-1.5 text-xs text-zinc-400 font-normal">
                                @{currentDriver.username}
                              </span>
                            )}
                          </Link>
                        ) : (
                          <span className="text-zinc-400 italic text-xs">Unassigned</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap text-xs">
                        {!comp ? (
                          <span className="text-zinc-400 italic">Not configured</span>
                        ) : comp.compensation_type === 'commission' ? (
                          <span className="font-semibold text-navy dark:text-gold">
                            {comp.commission_percentage}% Commission
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-600">
                            {formatSar(comp.fixed_salary_amount)} / mo
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            active
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                              : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link href={`/admin/vehicles/${v.id}`}>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs gap-1.5 text-navy dark:text-gold hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Records
                            </Button>
                          </Link>
                          <Link href={`/admin/vehicles/${v.id}/setup`}>
                            <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs gap-1.5">
                              <Settings className="h-3.5 w-3.5" />
                              Setup
                            </Button>
                          </Link>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${v.plate_number}`}
                            title="Delete vehicle (all dues clear required)"
                            onClick={() =>
                              setDeleteTarget({
                                id: v.id,
                                name: `${v.make} ${v.model} (${v.plate_number})`,
                                plate: v.plate_number,
                              })
                            }
                            className="h-8 w-8 text-zinc-400 hover:text-danger hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <FleetPaginationBar
            page={page}
            totalPages={totalPages}
            total={total}
            limit={limit}
            noun="vehicles"
            onPageChange={setPage}
            onLimitChange={(nextLimit) => {
              setLimit(nextLimit);
              setPage(1);
            }}
          />
        </CardContent>
      </Card>

      {deleteTarget && (
        <DeleteEntityModal
          type="vehicle"
          entityId={deleteTarget.id}
          entityName={deleteTarget.name}
          confirmMatch={deleteTarget.plate}
          open={Boolean(deleteTarget)}
          onOpenChange={(next) => {
            if (!next) setDeleteTarget(null);
          }}
          onDeleted={() => {
            vehiclesCache.clear();
            setReloadTick((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}
