'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { createClient } from '@/lib/supabase/client';
import { ReportTable, money } from '@/components/reports/ReportTable';

interface MoneyHistory {
  settlements: {
    month: string;
    opening_balance: number;
    cash_collected: number;
    vouchers_collected: number;
    expenses_paid: number;
    driver_pay: number;
    handovers_confirmed: number;
    closing_balance: number;
    settled_amount: number;
    written_off: number;
    write_off_reason: string | null;
    carried_forward: number;
    settle_method: string | null;
    settle_reference: string | null;
    note: string | null;
    closed_at: string;
  }[];
  pay: {
    month: string;
    vehicle: string;
    status: string;
    type: 'commission' | 'fixed_salary';
    commission_percentage: number | null;
    fixed_salary_amount: number | null;
    bonus_rate: number | null;
    days_applied: number | null;
    base_net: number | null;
    commission_amount: number;
    salary_amount: number;
    bonus_amount: number;
    amount: number;
  }[];
}

const monthName = (m: string) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${money(Math.abs(n))}`;

export function DriverSettlementsPay({ driverId }: { driverId: string }) {
  const [h, setH] = useState<MoneyHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let current = true;
    createClient()
      .rpc('get_driver_money_history', { p_driver_id: driverId })
      .then(({ data, error: err }) => {
        if (!current) return;
        if (err) setError(err.message);
        else setH(data as MoneyHistory);
      });
    return () => {
      current = false;
    };
  }, [driverId]);

  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!h) return null;

  const totalCount = h.settlements.length + h.pay.length;
  if (totalCount === 0) return null;

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="py-3 px-5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center justify-between w-full text-left cursor-pointer"
        >
          <div>
            <CardTitle className="text-sm font-semibold">
              Past Settlements &amp; Finalized Pay ({h.settlements.length} settled · {h.pay.length} payouts)
            </CardTitle>
          </div>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-ink-soft" />
          ) : (
            <ChevronDown className="h-4 w-4 text-ink-soft" />
          )}
        </button>
      </CardHeader>

      {expanded && (
        <CardContent className="pt-0 space-y-5">
          {h.settlements.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                Settled Months
              </p>
              <ReportTable
                rows={h.settlements}
                empty="No settled months."
                columns={[
                  { label: 'Month', cell: (s) => monthName(s.month) },
                  { label: 'Opening', num: true, cell: (s) => signed(s.opening_balance) },
                  {
                    label: 'Cash + Vouchers',
                    num: true,
                    cell: (s) => money(Number(s.cash_collected) + Number(s.vouchers_collected)),
                  },
                  { label: 'Expenses', num: true, cell: (s) => money(s.expenses_paid) },
                  { label: 'Pay', num: true, cell: (s) => money(s.driver_pay) },
                  { label: 'Handed Over', num: true, cell: (s) => money(s.handovers_confirmed) },
                  { label: 'Paid', num: true, cell: (s) => money(s.settled_amount) },
                  { label: 'Carried', num: true, cell: (s) => signed(s.carried_forward) },
                  {
                    label: 'Settled',
                    cell: (s) => (
                      <>
                        {s.settle_method
                          ? s.settle_method === 'bank_transfer'
                            ? 'Bank transfer'
                            : 'Cash'
                          : '–'}
                        <span className="block text-xs text-ink-soft">
                          {new Date(s.closed_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Riyadh' })}
                        </span>
                      </>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {h.pay.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                Payout Runs
              </p>
              <ReportTable
                rows={h.pay}
                empty="No payouts."
                columns={[
                  { label: 'Month', cell: (p) => monthName(p.month) },
                  { label: 'Vehicle', cell: (p) => p.vehicle },
                  {
                    label: 'Terms',
                    cell: (p) =>
                      p.type === 'commission'
                        ? `${p.commission_percentage}% of ${money(p.base_net)}`
                        : `Salary ${money(p.fixed_salary_amount)}${p.days_applied != null ? ` · ${p.days_applied}d` : ''}`,
                  },
                  { label: 'Pay', num: true, cell: (p) => <b>{money(p.amount)}</b> },
                  {
                    label: 'Status',
                    cell: (p) => (p.status === 'finalized' ? 'Finalized' : 'Draft'),
                  },
                ]}
              />
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
