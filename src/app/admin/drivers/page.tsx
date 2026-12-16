'use client';

import { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Link from 'next/link';
import { Search, Car, UserCheck, ChevronLeft, ChevronRight, ShieldAlert, AlertTriangle, X } from 'lucide-react';
import { useAdminRealtime } from '@/lib/realtime/AdminRealtimeContext';

interface Driver {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
  status: string;
  vehicle_id: string | null;
  vehicles: { make: string; model: string; plate_number: string } | null;
}

const PAGE_LIMIT = 50;

type StatusFilter = 'current' | 'Leaving' | 'Left' | 'all';
const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'current', label: 'Current' },
  { key: 'Leaving', label: 'Leaving' },
  { key: 'Left', label: 'Left' },
  { key: 'all', label: 'All' },
];

type AssignedFilter = 'all' | 'assigned' | 'unassigned';

export default function DriversList() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('current');
  const [assignedFilter, setAssignedFilter] = useState<AssignedFilter>('all');
  const queryKey = `${page}:${debouncedSearch}:${statusFilter}:${assignedFilter}`;
  const [listState, setListState] = useState<{
    key: string;
    drivers: Driver[];
    total: number;
    totalPages: number;
  }>({ key: '', drivers: [], total: 0, totalPages: 1 });
  const drivers = listState.drivers;
  const total = listState.total;
  const totalPages = listState.totalPages;
  const loading = listState.key !== queryKey;
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { complianceAlerts } = useAdminRealtime();
  const alertsByDriver = new Map<string, typeof complianceAlerts>();
  for (const a of complianceAlerts) {
    const list = alertsByDriver.get(a.driverId) ?? [];
    list.push(a);
    alertsByDriver.set(a.driverId, list);
  }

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

  // Fast 150ms debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 150);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    const key = queryKey;
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (assignedFilter !== 'all') params.set('assigned', assignedFilter);

    fetch(`/api/admin/drivers-list-full?${params}`)
      .then((r) => r.json())
      .then((res) => {
        if (!active) return;
        setListState({
          key,
          drivers: res.data ?? [],
          total: res.total ?? 0,
          totalPages: res.totalPages ?? 1,
        });
      });

    return () => {
      active = false;
    };
  }, [queryKey, page, debouncedSearch, statusFilter, assignedFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Drivers</h1>
          <p className="text-zinc-500 dark:text-zinc-400">
            Manage all registered drivers. · {total} total
          </p>
        </div>
        <Link href="/admin/drivers/add">
          <Button className="bg-navy hover:bg-navy-deep text-white shadow-sm w-full sm:w-auto">
            Add New Driver
          </Button>
        </Link>
      </header>

      <Card className="border-zinc-200 dark:border-zinc-800">
        <CardHeader className="py-4 px-5 border-b dark:border-zinc-800">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative w-full lg:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
              <Input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, @user, DRV code, plate… (/)"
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

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1" role="group" aria-label="Driver status">
                {STATUS_FILTERS.map((f) => (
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
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                      statusFilter === f.key
                        ? 'bg-navy text-white'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by vehicle assignment"
                value={assignedFilter}
                onChange={(e) => {
                  setAssignedFilter(e.target.value as AssignedFilter);
                  setPage(1);
                }}
                className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink"
              >
                <option value="all">All Vehicles</option>
                <option value="assigned">Assigned Only</option>
                <option value="unassigned">Unassigned Only</option>
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-zinc-500 uppercase bg-zinc-50 dark:bg-zinc-900/50 dark:text-zinc-400">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Name</th>
                  <th className="px-5 py-3.5 font-medium">Username</th>
                  <th className="px-5 py-3.5 font-medium">Assigned Vehicle</th>
                  <th className="px-5 py-3.5 font-medium">Status</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody
                className={`divide-y divide-zinc-200 dark:divide-zinc-800 ${
                  loading && drivers.length > 0 ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                {loading && drivers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-zinc-400 text-sm">
                      Loading drivers...
                    </td>
                  </tr>
                )}
                {!loading && drivers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-zinc-400 text-sm">
                      {debouncedSearch
                        ? 'No drivers match your search.'
                        : statusFilter === 'current' || statusFilter === 'all'
                          ? 'No drivers yet. Add your first driver to get started.'
                          : `No drivers with status ${statusFilter}.`}
                    </td>
                  </tr>
                )}
                {drivers.map((driver) => (
                  <tr key={driver.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                    <td className="px-5 py-3.5 font-medium">
                      <Link
                        href={`/admin/drivers/${driver.id}`}
                        className="font-semibold text-navy dark:text-gold hover:underline"
                      >
                        {driver.name}
                      </Link>
                      <span className="ml-2 text-xs text-zinc-400">{driver.driver_code}</span>
                    </td>
                    <td className="px-5 py-3.5 text-zinc-500">
                      {driver.username ? (
                        `@${driver.username}`
                      ) : (
                        <span className="text-zinc-300 italic">not set</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      {driver.vehicles ? (
                        <span className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
                          <Car className="h-3.5 w-3.5 text-navy dark:text-gold" />
                          {driver.vehicles.make} {driver.vehicles.model}
                          <span className="text-zinc-400 text-xs">
                            · {driver.vehicles.plate_number}
                          </span>
                        </span>
                      ) : (
                        <span className="text-zinc-400 italic text-xs">Unassigned</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            driver.status === 'Active'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                              : driver.status === 'Leaving'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
                                : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {driver.status}
                        </span>
                        {driver.status === 'Active' &&
                          (alertsByDriver.get(driver.id) ?? []).slice(0, 1).map((alert) => (
                            <span
                              key={alert.id}
                              title={alert.detail}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                alert.severity === 'danger'
                                  ? 'bg-red-100 text-danger dark:bg-red-950/40 dark:text-red-400'
                                  : 'bg-amber-100 text-warning dark:bg-amber-950/40 dark:text-gold'
                              }`}
                            >
                              {alert.severity === 'danger' ? (
                                <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
                              ) : (
                                <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                              )}
                              {alert.code === 'NO_RIDES_5D' || alert.code === 'NO_RIDES_3D'
                                ? `${alert.daysMissing}d no rides`
                                : alert.code === 'MISSING_RECEIPT'
                                  ? 'Missing receipt'
                                  : 'Alert'}
                            </span>
                          ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link href={`/admin/drivers/${driver.id}`}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs gap-1.5 text-navy dark:text-gold hover:text-navy hover:bg-slate-100"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Open Driver
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-zinc-200 dark:border-zinc-800 px-5 py-4">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="gap-1.5"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              <span className="text-sm text-zinc-500 dark:text-zinc-400">
                Page {page} of {totalPages} · {total} drivers
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="gap-1.5"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
