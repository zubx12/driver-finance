'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search, UserX, X } from 'lucide-react';
import { readApiError } from '@/lib/http/apiError';

export interface DriverPickerValue {
  id: string;
  name: string;
  username: string | null;
}

interface DriverSearchOption {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
}

export function SearchableDriverPicker({
  currentDriver,
  disabled,
  onSelect,
}: {
  currentDriver: DriverPickerValue | null;
  disabled?: boolean;
  onSelect: (driver: DriverPickerValue | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [openTick, setOpenTick] = useState(0);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const queryKey = open ? `${openTick}:${debouncedQuery}` : '';
  const [resultState, setResultState] = useState<{
    key: string;
    options: DriverSearchOption[];
    error: string | null;
  }>({ key: '', options: [], error: null });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 150);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!open || !queryKey) return;
    let active = true;
    const key = queryKey;
    const params = new URLSearchParams({ status: 'current', limit: '25' });
    if (debouncedQuery) params.set('search', debouncedQuery);

    fetch(`/api/admin/drivers-list-full?${params.toString()}`)
      .then(async (r) => {
        if (!r.ok) {
          throw new Error(await readApiError(r, 'Could not load drivers list.'));
        }
        return r.json();
      })
      .then((res) => {
        if (!active) return;
        setResultState({
          key,
          options: Array.isArray(res.data) ? res.data : [],
          error: null,
        });
      })
      .catch((err) => {
        if (!active) return;
        setResultState({
          key,
          options: [],
          error: err instanceof Error ? err.message : 'Could not load drivers list.',
        });
      });
    return () => {
      active = false;
    };
  }, [open, queryKey, debouncedQuery]);

  const loading = open && resultState.key !== queryKey;
  const options = resultState.key === queryKey ? resultState.options : [];
  const fetchError = resultState.key === queryKey ? resultState.error : null;

  const choose = (driver: DriverPickerValue | null) => {
    setOpen(false);
    setQuery('');
    onSelect(driver);
  };

  return (
    <div ref={rootRef} className="relative inline-block w-full max-w-[260px]">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((o) => {
            const next = !o;
            if (next) setOpenTick((t) => t + 1);
            return next;
          });
        }}
        aria-expanded={open}
        className="w-full h-9 px-3 rounded-lg border border-line bg-surface hover:bg-zinc-50 dark:hover:bg-zinc-900/50 text-left flex items-center justify-between gap-2 text-xs disabled:opacity-50"
      >
        <span className={`truncate ${currentDriver ? 'font-medium text-ink' : 'text-ink-soft italic'}`}>
          {currentDriver
            ? `${currentDriver.name}${currentDriver.username ? ` (@${currentDriver.username})` : ''}`
            : '— Unassigned —'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-soft shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 z-40 mt-1.5 w-72 rounded-xl border border-line bg-surface shadow-lg overflow-hidden">
          <div className="p-2 border-b border-line flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-ink-soft shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search driver, @user, DRV, Iqama…"
              className="w-full bg-transparent text-xs text-ink placeholder:text-ink-soft focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-ink-soft hover:text-ink"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto py-1 text-xs">
            <button
              type="button"
              onClick={() => choose(null)}
              className="w-full px-3 py-2 text-left flex items-center gap-2 text-ink-soft hover:bg-zinc-50 dark:hover:bg-zinc-900/50 border-b border-line/60"
            >
              <UserX className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">Unassign (No Driver)</span>
              {!currentDriver && <Check className="h-3.5 w-3.5 text-navy dark:text-gold" />}
            </button>

            {loading ? (
              <p className="px-3 py-3 text-ink-soft text-center">Loading drivers…</p>
            ) : fetchError ? (
              <p role="alert" className="px-3 py-3 text-red-600 text-center font-medium">
                {fetchError}
              </p>
            ) : options.length === 0 ? (
              <p className="px-3 py-3 text-ink-soft text-center">No matching drivers</p>
            ) : (
              options.map((d) => {
                const selected = currentDriver?.id === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => choose({ id: d.id, name: d.name, username: d.username })}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 ${
                      selected ? 'bg-navy/5 dark:bg-slate-800/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">{d.name}</p>
                      <p className="text-[11px] text-ink-soft truncate">
                        {d.driver_code}
                        {d.username ? ` · @${d.username}` : ''}
                      </p>
                    </div>
                    {selected && <Check className="h-3.5 w-3.5 text-navy dark:text-gold shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
