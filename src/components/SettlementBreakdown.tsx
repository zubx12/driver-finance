import type { DriverSettlement } from '@/lib/data/settlements';
import { formatAmount } from '@/lib/format';

const fmt = formatAmount;

/** Signed amount: "+1,000" / "−1,000" / "0". */
export const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${fmt(Math.abs(n))}`;

/** Who owes whom, in words, for a balance (+ driver owes the office). */
export function balanceWords(n: number, who: 'office' | 'driver'): string {
  if (Number(n) === 0) return 'Nothing owed';
  if (n > 0) return who === 'office' ? `Driver owes SAR ${fmt(n)}` : `You owe the office SAR ${fmt(n)}`;
  return who === 'office' ? `Office owes SAR ${fmt(-n)}` : `The office owes you SAR ${fmt(-n)}`;
}

/** The settlement formula, line by line (money-flow plan §2). */
export function SettlementBreakdown({
  s,
  liveEstimatedPay = 0,
  who = 'office',
}: {
  s: DriverSettlement;
  liveEstimatedPay?: number;
  who?: 'office' | 'driver';
}) {
  const isDriver = who === 'driver';
  const effectivePay =
    s.status === 'open' && Number(s.driver_pay) === 0 && liveEstimatedPay > 0
      ? liveEstimatedPay
      : s.driver_pay;
  const isLiveEstimate = s.status === 'open' && Number(s.driver_pay) === 0 && liveEstimatedPay > 0;
  const effectiveClosing =
    s.status === 'open' && isLiveEstimate
      ? Math.round((Number(s.closing_balance) - effectivePay) * 100) / 100
      : s.closing_balance;

  const lines: { label: string; value: number; hint?: string }[] = [
    ...(Number(s.opening_balance) !== 0
      ? [{ label: 'Opening balance', value: s.opening_balance, hint: 'carried from last month' }]
      : []),
    { label: isDriver ? 'Cash you collected' : 'Cash collected', value: s.cash_collected },
    ...(Number(s.vouchers_collected) !== 0
      ? [
          {
            label: isDriver ? 'Vouchers you collected in cash' : 'Vouchers collected in cash',
            value: s.vouchers_collected,
          },
        ]
      : []),
    {
      label: isDriver ? 'Expenses paid by you' : 'Expenses paid by driver',
      value: -s.expenses_paid,
    },
    {
      label: isDriver
        ? isLiveEstimate
          ? 'Your earned pay (live)'
          : 'Your pay'
        : isLiveEstimate
          ? 'Earned pay (live)'
          : 'Driver pay',
      value: -effectivePay,
      hint: isLiveEstimate
        ? 'commission / salary up to today'
        : s.pay_lines.length > 1
          ? s.pay_lines.map(p => `${p.vehicle} ${fmt(p.driver_pay)}`).join(', ')
          : undefined,
    },
    {
      label: isDriver ? 'Cash you gave office' : 'Cash handed over',
      value: -s.handovers_confirmed,
    },
    ...(Number(s.payouts_paid ?? 0) > 0
      ? [
          {
            label: isDriver ? 'Money paid to you' : 'Payouts paid to driver',
            value: Number(s.payouts_paid),
          },
        ]
      : []),
  ];
  return (
    <div className="text-sm">
      {lines.map(l => (
        <div key={l.label} className="flex justify-between gap-3 py-1.5">
          <span className="text-zinc-600 dark:text-zinc-400">
            {l.label}{l.hint && <span className="block text-[11px] text-zinc-400">{l.hint}</span>}
          </span>
          <span className={`tabular-nums font-medium ${l.value < 0 ? 'text-rose-600' : ''}`}>{signed(l.value)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-3 pt-2.5 mt-1 border-t border-zinc-200 dark:border-zinc-800 font-bold">
        <span>{s.status === 'closed' ? 'Closing balance' : 'Month balance'}</span>
        <span className="tabular-nums">{signed(effectiveClosing)}</span>
      </div>
      {s.status === 'closed' && (
        <>
          <div className="flex justify-between gap-3 py-1 text-zinc-600 dark:text-zinc-400">
            <span>Paid at settlement{s.settle_method ? ` (${s.settle_method === 'bank_transfer' ? 'bank transfer' : 'cash'}${s.settle_reference ? `, ref ${s.settle_reference}` : ''})` : ''}</span>
            <span className="tabular-nums">{fmt(s.settled_amount ?? 0)}</span>
          </div>
          {Number(s.written_off ?? 0) > 0 && (
            <div className="flex justify-between gap-3 py-1 text-zinc-600 dark:text-zinc-400">
              <span>Written off{s.write_off_reason ? ` (${s.write_off_reason})` : ''}</span>
              <span className="tabular-nums">{fmt(s.written_off ?? 0)}</span>
            </div>
          )}
          <div className="flex justify-between gap-3 py-1 font-semibold">
            <span>Carried to next month</span>
            <span className="tabular-nums">{signed(s.carried_forward ?? 0)}</span>
          </div>
        </>
      )}
      {(s.handovers_submitted_count > 0 || s.handovers_disputed > 0) && (
        <p className="text-[11px] text-amber-600 mt-2">
          Not counted: {s.handovers_submitted_count > 0 ? `SAR ${fmt(s.handovers_submitted)} waiting for confirmation` : ''}
          {s.handovers_submitted_count > 0 && s.handovers_disputed > 0 ? ', ' : ''}
          {s.handovers_disputed > 0 ? `SAR ${fmt(s.handovers_disputed)} disputed` : ''}
        </p>
      )}
    </div>
  );
}
