'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, Printer, SlidersHorizontal, Users } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  applyLedgerPrintConfig,
  DEFAULT_LEDGER_PRINT_CONFIG,
  formatRangeLabel,
  groupRangeEntriesByDriver,
  LEDGER_PRINT_PRESETS,
  type LedgerPrintConfig,
  type RangeExpense,
  type RangeRide,
  type VoucherPrintFilter,
} from '@/lib/data/dailyLedger';
import { formatSar } from '@/lib/format';

export function LedgerPrintOptionsModal({
  open,
  onOpenChange,
  rides,
  expenses,
  context,
  onConfirmPrint,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rides: RangeRide[];
  expenses: RangeExpense[];
  context: 'driver' | 'vehicle';
  onConfirmPrint: (config: LedgerPrintConfig) => void;
}) {
  const [config, setConfig] = useState<LedgerPrintConfig>(DEFAULT_LEDGER_PRINT_CONFIG);
  const [activePreset, setActivePreset] = useState<string>('full');

  const payerNames = useMemo(() => {
    const s = new Set<string>();
    for (const r of rides) {
      if (r.payment_method === 'Voucher') {
        s.add(r.payer_name?.trim() || 'Other');
      }
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [rides]);

  const driverSegments = useMemo(
    () => (context === 'vehicle' ? groupRangeEntriesByDriver(rides, expenses) : []),
    [context, rides, expenses]
  );

  const preview = useMemo(
    () => applyLedgerPrintConfig(rides, expenses, config),
    [rides, expenses, config]
  );

  const totalPreviewEntries = preview.rides.length + preview.expenses.length;
  const previewNet = preview.summary.total_revenue - preview.summary.expenses_total;

  const updateConfig = (patch: Partial<LedgerPrintConfig>) => {
    setActivePreset('custom');
    setConfig((curr) => ({ ...curr, ...patch }));
  };

  const toggleDriver = (key: string) => {
    const allKeys = driverSegments.map((d) => d.key);
    const currentSet = new Set(config.selectedDrivers ?? allKeys);
    if (currentSet.has(key)) {
      if (currentSet.size <= 1) return; // keep at least one driver selected
      currentSet.delete(key);
    } else {
      currentSet.add(key);
    }
    const nextArr = Array.from(currentSet);
    updateConfig({
      selectedDrivers: nextArr.length === allKeys.length ? null : nextArr,
    });
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setConfig(DEFAULT_LEDGER_PRINT_CONFIG);
      setActivePreset('full');
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <SlidersHorizontal className="h-5 w-5 text-navy dark:text-gold" />
            Print Options &amp; Checkpoints
          </DialogTitle>
          <DialogDescription>
            Choose a quick preset or toggle individual rows, columns, and driver splits before printing or saving as PDF.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          {/* 1. 1-Click Presets */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              1. Quick Presets
            </p>
            <div className="grid grid-cols-2 gap-2">
              {LEDGER_PRINT_PRESETS.map((preset) => {
                const active = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setConfig((curr) => preset.apply(curr));
                      setActivePreset(preset.id);
                    }}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                      active
                        ? 'border-navy bg-navy/5 dark:border-gold dark:bg-gold/10'
                        : 'border-line bg-surface hover:bg-canvas'
                    }`}
                  >
                    <p className={`text-xs font-bold ${active ? 'text-navy dark:text-gold' : 'text-ink'}`}>
                      {preset.label}
                    </p>
                    <p className="text-[11px] text-ink-soft mt-0.5">{preset.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. What Rows to Include */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              2. Entries to Print
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['includeCash', 'Cash Rides', 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'],
                  ['includeVouchers', 'V (Vouchers)', 'border-amber-300 bg-amber-50/70 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'],
                  ['includeExpenses', 'Expenses', 'border-rose-300 bg-rose-50/70 text-rose-800 dark:bg-rose-950/30 dark:text-rose-300'],
                ] as const
              ).map(([field, label, activeCls]) => {
                const checked = config[field];
                return (
                  <label
                    key={field}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer select-none ${
                      checked ? activeCls : 'border-line bg-surface text-ink-soft'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => updateConfig({ [field]: e.target.checked })}
                      className="h-3.5 w-3.5 accent-navy"
                    />
                    {label}
                  </label>
                );
              })}
            </div>

            {config.includeVouchers && payerNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5 text-xs">
                  {(
                    [
                      ['all', 'All V'],
                      ['outstanding', 'Outstanding'],
                      ['collected', 'Collected'],
                    ] as [VoucherPrintFilter, string][]
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateConfig({ voucherStatus: val })}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        config.voucherStatus === val
                          ? 'bg-navy text-white'
                          : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {payerNames.length > 1 && (
                  <select
                    aria-label="Filter by voucher company"
                    value={config.payerName}
                    onChange={(e) => updateConfig({ payerName: e.target.value })}
                    className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
                  >
                    <option value="all">All V Companies</option>
                    {payerNames.map((p) => (
                      <option key={p} value={p}>
                        {p} (V)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* 3. Multi-Driver Split Checkpoints (when 2+ drivers drove in this range) */}
          {driverSegments.length > 1 && (
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-navy dark:text-gold" />
                  Drivers in Period ({driverSegments.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy dark:text-gold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.splitByDriver}
                    onChange={(e) => updateConfig({ splitByDriver: e.target.checked })}
                    className="h-3.5 w-3.5 accent-navy"
                  />
                  Separate table per driver
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {driverSegments.map((seg) => {
                  const selected =
                    config.selectedDrivers === null || config.selectedDrivers.includes(seg.key);
                  return (
                    <label
                      key={seg.key}
                      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                        selected
                          ? 'border-navy/40 bg-surface font-semibold text-ink'
                          : 'border-line bg-surface/50 text-ink-soft'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleDriver(seg.key)}
                        className="h-3.5 w-3.5 accent-navy"
                      />
                      <span>{seg.driverName}</span>
                      <span className="text-[10px] text-ink-soft">
                        ({formatRangeLabel(seg.from, seg.to)})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Columns, Sections & Layout Checkpoints */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              3. Sections &amp; Page Setup
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['showHeader', 'Corporate Header & Info'],
                  ['showSummaryStrip', 'Top Color Summary Strip'],
                  ['showSubtitles', 'Routes, Notes & Refs'],
                  ['showRemarks', 'Remarks / Status Column'],
                  ['showSignatureBlock', 'Signature & Stamp Lines'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={config[field]}
                    onChange={(e) => updateConfig({ [field]: e.target.checked })}
                    className="h-3.5 w-3.5 accent-navy"
                  />
                  {label}
                </label>
              ))}

              <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-1.5 text-xs">
                <span className="font-medium text-ink">Page</span>
                <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => updateConfig({ orientation: 'portrait' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      config.orientation === 'portrait' ? 'bg-navy text-white' : 'text-ink-soft'
                    }`}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    onClick={() => updateConfig({ orientation: 'landscape' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      config.orientation === 'landscape' ? 'bg-navy text-white' : 'text-ink-soft'
                    }`}
                  >
                    Landscape
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Totals Preview */}
          <div className="rounded-xl border border-navy/20 bg-navy/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              Ready: {totalPreviewEntries} {totalPreviewEntries === 1 ? 'entry' : 'entries'}
            </span>
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-semibold tabular-nums">
              {config.includeCash && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  Cash {formatSar(preview.summary.cash_revenue)}
                </span>
              )}
              {config.includeVouchers && (
                <span className="text-amber-700 dark:text-amber-400">
                  V {formatSar(preview.summary.voucher_revenue)}
                </span>
              )}
              {config.includeExpenses && (
                <span className="text-rose-700 dark:text-rose-400">
                  Exp {formatSar(preview.summary.expenses_total)}
                </span>
              )}
              <span className="text-ink">Net {formatSar(previewNet)}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={totalPreviewEntries === 0}
            onClick={() => {
              onOpenChange(false);
              onConfirmPrint(config);
            }}
            className="gap-1.5 bg-navy hover:bg-navy-deep text-white"
          >
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
