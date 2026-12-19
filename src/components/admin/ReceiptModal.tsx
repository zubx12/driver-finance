'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ExternalLink, Loader2, X } from 'lucide-react';
import { getReceiptSignedUrl } from '@/lib/data/expenses';
import { useToast } from '@/components/ui/ToastProvider';

async function resolveAdminReceiptUrl(path: string): Promise<string> {
  try {
    return await getReceiptSignedUrl(path, 300);
  } catch {
    const res = await fetch(`/api/admin/receipt-url?path=${encodeURIComponent(path)}`);
    const body = (await res.json().catch(() => null)) as { signedUrl?: string; message?: string } | null;
    if (!res.ok || !body?.signedUrl) {
      throw new Error(body?.message || 'Receipt could not be loaded.');
    }
    return body.signedUrl;
  }
}

export function ReceiptModal({
  path,
  onClose,
}: {
  path: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [loaded, setLoaded] = useState<{
    path: string;
    url: string | null;
    error: string | null;
  } | null>(null);
  const [imgErrorPath, setImgErrorPath] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    let active = true;

    resolveAdminReceiptUrl(path)
      .then((signed) => {
        if (active) setLoaded({ path, url: signed, error: null });
      })
      .catch((e) => {
        if (!active) return;
        const msg = e instanceof Error ? e.message : 'Receipt could not be loaded.';
        setLoaded({ path, url: null, error: msg });
        toast.error(msg);
      });

    return () => {
      active = false;
    };
  }, [path, toast]);

  useEffect(() => {
    if (!path) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [path, onClose]);

  if (!path || typeof document === 'undefined') return null;

  const loading = loaded?.path !== path;
  const url = loaded?.path === path ? loaded.url : null;
  const error = loaded?.path === path ? loaded.error : null;
  const imgError = imgErrorPath === path;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 print:hidden"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Expense Receipt"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-line bg-surface shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-navy text-white">
          <h3 className="text-sm font-bold tracking-tight">Expense Receipt</h3>
          <div className="flex items-center gap-2">
            {url && !imgError && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Full Size
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
              aria-label="Close receipt modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-4 bg-canvas flex flex-col items-center justify-center min-h-[260px] max-h-[80vh] overflow-auto">
          {loading ? (
            <div className="flex flex-col items-center gap-2 py-12 text-ink-soft text-sm">
              <Loader2 className="h-7 w-7 animate-spin text-navy dark:text-gold" />
              <span>Loading receipt…</span>
            </div>
          ) : error || imgError ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center max-w-md">
              <AlertCircle className="h-8 w-8 text-danger" />
              <p className="text-sm font-semibold text-danger">
                {error ?? 'The receipt image could not be displayed.'}
              </p>
              <p className="text-xs text-ink-soft break-all">{path}</p>
            </div>
          ) : url ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={url}
              alt="Expense receipt"
              onError={() => setImgErrorPath(path)}
              className="max-h-[72vh] w-auto max-w-full rounded-xl border border-line object-contain bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
