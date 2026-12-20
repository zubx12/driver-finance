import type { ReactNode } from 'react';
import { formatSignedAmount } from '@/lib/format';

export const money = (n: number | null | undefined) =>
  n == null ? '–' : formatSignedAmount(n);

export function EditedByAdminTag({
  editedAt,
  originalAmount,
  currentAmount,
  reason,
  label = 'Edited by Admin',
}: {
  editedAt?: string | null;
  originalAmount?: number | null;
  currentAmount?: number | null;
  reason?: string | null;
  label?: string;
}) {
  if (!editedAt) return null;
  const changed =
    originalAmount != null &&
    currentAmount != null &&
    Number(originalAmount) !== Number(currentAmount);
  return (
    <span
      className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 [print-color-adjust:exact]"
      title={reason ?? undefined}
    >
      {label}
      {changed ? ` · was ${money(originalAmount)}` : ''}
    </span>
  );
}

export type ReportAccent = 'navy' | 'emerald' | 'amber' | 'rose';

const ACCENT_BAR: Record<ReportAccent, string> = {
  navy: 'border-l-navy dark:border-l-gold bg-navy/5 dark:bg-slate-900/50 text-navy dark:text-gold',
  emerald: 'border-l-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300',
  amber: 'border-l-amber-600 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300',
  rose: 'border-l-rose-600 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300',
};

export function ReportSection({
  title,
  children,
  note,
  accent = 'navy',
}: {
  title: string;
  children: ReactNode;
  note?: string;
  accent?: ReportAccent;
}) {
  return (
    <section className="space-y-2.5 break-inside-avoid-page">
      <div
        className={`border-l-4 rounded-r-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 [print-color-adjust:exact] ${ACCENT_BAR[accent]}`}
      >
        <h2 className="text-sm font-bold tracking-tight">{title}</h2>
        {note && (
          <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300 print:text-zinc-700 tabular-nums">
            {note}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
  /** Right-aligned numbers. */
  num?: boolean;
}

export function ReportTable<T>({
  rows,
  columns,
  empty,
  footer,
}: {
  rows: T[];
  columns: Column<T>[];
  empty?: string;
  footer?: ReactNode[];
}) {
  if (rows.length === 0) {
    return (
      <p className="text-xs text-zinc-500 print:text-zinc-700 px-1">
        {empty ?? 'None.'}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto print:overflow-visible rounded-lg border border-zinc-200 dark:border-zinc-800 print:border-slate-300">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-navy text-white [print-color-adjust:exact]">
            {columns.map((c) => (
              <th
                key={c.label}
                className={`py-2 px-2.5 font-semibold whitespace-nowrap ${c.num ? 'text-right' : 'text-left'}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 print:divide-slate-200">
          {rows.map((r, i) => (
            <tr
              key={i}
              className="even:bg-slate-50/70 dark:even:bg-zinc-900/40 print:even:bg-slate-50 [print-color-adjust:exact] break-inside-avoid"
            >
              {columns.map((c) => (
                <td
                  key={c.label}
                  className={`py-1.5 px-2.5 align-top ${c.num ? 'text-right tabular-nums whitespace-nowrap font-medium' : ''}`}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && (
          <tfoot>
            <tr className="bg-navy/5 dark:bg-slate-900/70 border-t-2 border-navy/25 print:border-slate-400 font-bold [print-color-adjust:exact]">
              {footer.map((f, i) => (
                <td
                  key={i}
                  className={`py-2 px-2.5 ${columns[i]?.num ? 'text-right tabular-nums whitespace-nowrap' : ''}`}
                >
                  {f}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Label / value lines, e.g. the payout calculation. */
export function ReportLines({
  lines,
}: {
  lines: { label: string; value: number | null; bold?: boolean; hint?: string }[];
}) {
  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 print:border-slate-300 overflow-hidden max-w-md">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {lines.map((l) => (
            <tr
              key={l.label}
              className={
                l.bold
                  ? 'bg-navy/5 dark:bg-slate-900/70 font-bold border-t-2 border-navy/30 print:border-slate-400 [print-color-adjust:exact]'
                  : ''
              }
            >
              <td className="py-1.5 px-3">
                {l.label}
                {l.hint && (
                  <span className="text-xs text-zinc-500 print:text-zinc-700"> ({l.hint})</span>
                )}
              </td>
              <td
                className={`py-1.5 px-3 text-right tabular-nums ${
                  l.value != null && l.value < 0 ? 'text-rose-700 dark:text-rose-400' : ''
                }`}
              >
                {money(l.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportSignatureFooter({
  showSignatureBlock = false,
}: {
  showSignatureBlock?: boolean;
}) {
  return (
    <footer className="space-y-4 pt-4">
      {showSignatureBlock && (
        <div className="grid grid-cols-3 gap-8 pt-6 border-t border-slate-300 text-center text-[11px] text-slate-600 dark:text-zinc-400 break-inside-avoid">
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Prepared By (Admin)</p>
          </div>
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Driver Signature</p>
          </div>
          <div>
            <div className="h-10 border-b border-slate-400" />
            <p className="font-semibold mt-1.5">Office Approval / Stamp</p>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between text-[10px] text-zinc-400 print:text-zinc-600 border-t border-zinc-200 dark:border-zinc-800 print:border-slate-300 pt-2">
        <span>Driver Finance · Riyadh Time (UTC+3)</span>
        <span>
          Printed {new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}
        </span>
      </div>
    </footer>
  );
}
