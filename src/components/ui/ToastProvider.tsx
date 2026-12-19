'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  detail?: string;
}

interface ToastApi {
  success: (title: string, detail?: string) => void;
  error: (title: string, detail?: string) => void;
  info: (title: string, detail?: string) => void;
}

const noop = () => {};
const ToastContext = createContext<ToastApi>({
  success: noop,
  error: noop,
  info: noop,
});

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((curr) => curr.filter((t) => t.id !== id));
  }, []);

  const dismissLatest = useCallback(() => {
    setItems((curr) => curr.slice(0, -1));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, detail?: string) => {
      const cleanTitle = title.trim();
      const cleanDetail = detail?.trim() || undefined;
      if (!cleanTitle) return;
      const id = nextId++;
      setItems((curr) => {
        if (
          curr.some(
            (t) =>
              t.kind === kind &&
              t.title === cleanTitle &&
              t.detail === cleanDetail
          )
        ) {
          return curr;
        }
        return [...curr.slice(-2), { id, kind, title: cleanTitle, detail: cleanDetail }];
      });
      // Errors stay until manually dismissed so users never miss a failure.
      if (kind !== 'error') {
        setTimeout(() => {
          dismiss(id);
        }, 3500);
      }
    },
    [dismiss]
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, detail) => push('success', title, detail),
      error: (title, detail) => push('error', title, detail),
      info: (title, detail) => push('info', title, detail),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {items.length > 0 && (
        <div
          onClick={dismissLatest}
          className="fixed inset-0 z-[110] flex items-center justify-center p-5 bg-black/40 sm:inset-auto sm:bottom-4 sm:right-4 sm:w-96 sm:block sm:p-0 sm:bg-transparent sm:pointer-events-none print:hidden"
          aria-live="polite"
        >
          <div className="w-full max-w-sm sm:max-w-none space-y-2.5">
            {items.map((t, index) => {
              const isError = t.kind === 'error';
              const isSuccess = t.kind === 'success';
              // On mobile center modal, show only the latest card cleanly; desktop stacks.
              const isLatest = index === items.length - 1;

              return (
                <div
                  key={t.id}
                  role={isError ? 'alert' : 'status'}
                  onClick={(e) => e.stopPropagation()}
                  className={`${
                    isLatest ? 'flex' : 'hidden sm:flex'
                  } pointer-events-auto flex-col items-center text-center gap-3 rounded-3xl sm:rounded-2xl border border-line border-t-4 sm:border-t sm:border-l-4 bg-surface dark:bg-zinc-900 p-6 sm:p-3.5 shadow-2xl sm:flex-row sm:items-start sm:text-left ${
                    isError
                      ? 'border-t-danger sm:border-t-line sm:border-l-danger'
                      : isSuccess
                      ? 'border-t-success sm:border-t-line sm:border-l-success'
                      : 'border-t-navy dark:border-t-gold sm:border-t-line sm:border-l-navy dark:sm:border-l-gold'
                  }`}
                >
                  <div
                    className={`h-14 w-14 sm:h-9 sm:w-9 rounded-2xl sm:rounded-xl flex items-center justify-center shrink-0 ${
                      isError
                        ? 'bg-danger/15 text-danger'
                        : isSuccess
                        ? 'bg-success/15 text-success'
                        : 'bg-navy/10 text-navy dark:bg-gold/15 dark:text-gold'
                    }`}
                  >
                    {isError ? (
                      <AlertCircle className="h-7 w-7 sm:h-5 sm:w-5" strokeWidth={2.2} />
                    ) : isSuccess ? (
                      <CheckCircle2 className="h-7 w-7 sm:h-5 sm:w-5" strokeWidth={2.2} />
                    ) : (
                      <Info className="h-7 w-7 sm:h-5 sm:w-5" strokeWidth={2.2} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 sm:pt-0.5">
                    <p className="text-base sm:text-sm font-bold text-ink dark:text-white leading-tight">
                      {t.title}
                    </p>
                    {t.detail && (
                      <p className="text-sm sm:text-xs font-medium text-ink-soft dark:text-zinc-300 mt-1 sm:mt-0.5 leading-snug tabular-nums">
                        {t.detail}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => dismiss(t.id)}
                    className={`sm:hidden w-full h-11 mt-1 rounded-xl font-bold text-sm cursor-pointer ${
                      isError
                        ? 'bg-danger text-white hover:opacity-95'
                        : 'bg-navy text-white hover:bg-navy-deep'
                    }`}
                  >
                    OK
                  </button>

                  <button
                    type="button"
                    onClick={() => dismiss(t.id)}
                    aria-label="Dismiss notification"
                    className="hidden sm:flex h-9 w-9 -mr-1 -mt-0.5 rounded-xl items-center justify-center text-ink-soft hover:text-ink hover:bg-canvas shrink-0 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
