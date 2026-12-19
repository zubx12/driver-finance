'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileText, Printer, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function LedgerActionsMenu({
  disabled = false,
  hasVouchers,
  onExportCsv,
  onPrintLedger,
  onOpenPrintOptions,
  onPrintVouchers,
  onExportVouchersCsv,
}: {
  disabled?: boolean;
  hasVouchers: boolean;
  onExportCsv: () => void;
  onPrintLedger: () => void;
  onOpenPrintOptions?: () => void;
  onPrintVouchers: () => void;
  onExportVouchersCsv?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={wrapRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className="h-9 rounded-lg gap-1.5 text-xs font-semibold border-line bg-surface"
      >
        <Printer className="h-3.5 w-3.5" />
        <span>Export / Print</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-soft" />
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-56 rounded-xl border border-line bg-surface shadow-lg py-1.5 z-30"
        >
          {onOpenPrintOptions && (
            <button
              type="button"
              role="menuitem"
              onClick={() => run(onOpenPrintOptions)}
              className="w-full px-3.5 py-2 text-left text-xs font-bold text-navy dark:text-gold hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2.5 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              Print with Options…
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onPrintLedger)}
            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-ink hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2.5 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-navy dark:text-gold shrink-0" />
            Quick Print Full Ledger
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportCsv)}
            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-ink hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-navy dark:text-gold shrink-0" />
            Save Ledger CSV
          </button>

          <div className="my-1 border-t border-line" />

          <button
            type="button"
            role="menuitem"
            disabled={!hasVouchers}
            onClick={() => run(onPrintVouchers)}
            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-ink hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2.5 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            Print V (Vouchers) Only
          </button>

          {onExportVouchersCsv && (
            <button
              type="button"
              role="menuitem"
              disabled={!hasVouchers}
              onClick={() => run(onExportVouchersCsv)}
              className="w-full px-3.5 py-2 text-left text-xs font-semibold text-ink hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              Save Vouchers CSV
            </button>
          )}
        </div>
      )}
    </div>
  );
}
