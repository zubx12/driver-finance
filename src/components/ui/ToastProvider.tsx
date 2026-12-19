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
        }, 3800);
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
          className="fixed top-3 inset-x-3 pt-safe sm:top-auto sm:left-auto sm:bottom-4 sm:right-4 sm:w-96 z-[110] space-y-2 pointer-events-none print:hidden"
          aria-live="polite"
        >
          {items.map((t) => {
            const isError = t.kind === 'error';
            const isSuccess = t.kind === 'success';
            return (
              <div
                key={t.id}
                role={isError ? 'alert' : 'status'}
                className={`pointer-events-auto flex items-start gap-3 rounded-2xl border border-line border-l-4 bg-surface dark:bg-zinc-900 p-3.5 shadow-xl ${
                  isError
                    ? 'border-l-danger'
                    : isSuccess
                    ? 'border-l-success'
                    : 'border-l-navy dark:border-l-gold'
                }`}
              >
                <div
                  className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isError
                      ? 'bg-danger/15 text-danger'
                      : isSuccess
                      ? 'bg-success/15 text-success'
                      : 'bg-navy/10 text-navy dark:bg-gold/15 dark:text-gold'
                  }`}
                >
                  {isError ? (
                    <AlertCircle className="h-5 w-5" strokeWidth={2.2} />
                  ) : isSuccess ? (
                    <CheckCircle2 className="h-5 w-5" strokeWidth={2.2} />
                  ) : (
                    <Info className="h-5 w-5" strokeWidth={2.2} />
                  )}
                </div>

                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-sm font-bold text-ink dark:text-white leading-tight">
                    {t.title}
                  </p>
                  {t.detail && (
                    <p className="text-xs font-medium text-ink-soft dark:text-zinc-300 mt-0.5 leading-snug tabular-nums">
                      {t.detail}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="h-9 w-9 -mr-1 -mt-0.5 rounded-xl flex items-center justify-center text-ink-soft hover:text-ink hover:bg-canvas shrink-0 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
