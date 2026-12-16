'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Car, Search, User, X } from 'lucide-react';

interface DriverResult {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
  status: string;
  vehicles: { plate_number: string } | null;
}

interface VehicleResult {
  id: string;
  make: string;
  model: string;
  plate_number: string;
  status: string;
  drivers: { name: string }[] | null;
}

export function AdminQuickSearch() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [resultState, setResultState] = useState<{
    key: string;
    drivers: DriverResult[];
    vehicles: VehicleResult[];
  }>({ key: '', drivers: [], vehicles: [] });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 150);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) return;
    let active = true;
    const key = debouncedQuery;
    const dParams = new URLSearchParams({ search: debouncedQuery, limit: '5', page: '1' });
    const vParams = new URLSearchParams({ paginated: '1', page: '1', limit: '5', search: debouncedQuery });

    Promise.all([
      fetch(`/api/admin/drivers-list-full?${dParams}`).then((r) => (r.ok ? r.json() : { data: [] })),
      fetch(`/api/admin/vehicles-list-full?${vParams}`).then((r) => (r.ok ? r.json() : { data: [] })),
    ])
      .then(([dRes, vRes]) => {
        if (!active) return;
        setResultState({
          key,
          drivers: Array.isArray(dRes.data) ? dRes.data : [],
          vehicles: Array.isArray(vRes.data) ? vRes.data : [],
        });
      })
      .catch(() => {
        if (!active) return;
        setResultState({ key, drivers: [], vehicles: [] });
      });

    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  const drivers = debouncedQuery ? resultState.drivers : [];
  const vehicles = debouncedQuery ? resultState.vehicles : [];
  const loading = Boolean(debouncedQuery) && resultState.key !== debouncedQuery;

  const navigate = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };

  const showDropdown = open && query.trim().length > 0;

  return (
    <div ref={rootRef} className="relative w-64 xl:w-80">
      <div className="relative flex items-center">
        <Search className="absolute left-3 h-4 w-4 text-ink-soft pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Quick find car or driver… (Ctrl+K)"
          aria-label="Quick find vehicle or driver"
          className="h-9 w-full rounded-lg border border-line bg-zinc-50 dark:bg-slate-900 pl-9 pr-8 text-xs font-medium text-ink placeholder:text-ink-soft focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResultState({ key: '', drivers: [], vehicles: [] });
            }}
            aria-label="Clear quick search"
            className="absolute right-2.5 text-ink-soft hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 rounded-xl border border-line bg-surface shadow-xl overflow-hidden text-xs">
          {loading && drivers.length === 0 && vehicles.length === 0 ? (
            <p className="px-4 py-4 text-center text-ink-soft">Searching fleet…</p>
          ) : drivers.length === 0 && vehicles.length === 0 ? (
            <p className="px-4 py-4 text-center text-ink-soft">No matching cars or drivers</p>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-line">
              {vehicles.length > 0 && (
                <div className="py-1">
                  <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    Vehicles
                  </p>
                  {vehicles.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => navigate(`/admin/vehicles/${v.id}`)}
                      className="w-full px-3 py-2 text-left flex items-center gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    >
                      <Car className="h-4 w-4 text-navy dark:text-gold shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink truncate">
                          {v.plate_number} · {v.make} {v.model}
                        </p>
                        <p className="text-[11px] text-ink-soft truncate">
                          {v.drivers?.[0]?.name ? `Driver: ${v.drivers[0].name}` : 'Unassigned'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {drivers.length > 0 && (
                <div className="py-1">
                  <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    Drivers
                  </p>
                  {drivers.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => navigate(`/admin/drivers/${d.id}`)}
                      className="w-full px-3 py-2 text-left flex items-center gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    >
                      <User className="h-4 w-4 text-navy dark:text-gold shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink truncate">
                          {d.name} <span className="text-ink-soft font-normal">({d.driver_code})</span>
                        </p>
                        <p className="text-[11px] text-ink-soft truncate">
                          {d.vehicles ? `Vehicle: ${d.vehicles.plate_number}` : 'Unassigned'}
                          {d.username ? ` · @${d.username}` : ''}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
