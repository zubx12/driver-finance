'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useDriver } from '@/contexts/DriverContext';
import { currentMonth, fetchSettlement, monthLabel, previousMonth, type DriverSettlement } from '@/lib/data/settlements';
import { SettlementBreakdown, balanceWords } from '@/components/SettlementBreakdown';

export function MySettlementCard() {
  const { driverId } = useDriver();
  const [month, setMonth] = useState(previousMonth());
  const [data, setData] = useState<DriverSettlement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!driverId) return;
    let current = true;
    fetchSettlement(driverId, month)
      .then((s) => {
        if (current) {
          setData(s);
          setFailed(false);
        }
      })
      .catch(() => {
        if (current) {
          setData(null);
          setFailed(true);
        }
      });
    return () => {
      current = false;
    };
  }, [driverId, month]);

  const months = [previousMonth(), currentMonth()];
  const s = data && data.period_start.startsWith(month) ? data : null;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="font-bold text-sm text-ink">Monthly Pay</h2>
        <div className="flex gap-1">
          {months.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonth(m)}
              className={`text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer ${
                m === month
                  ? 'bg-navy text-white border-navy'
                  : 'border-line bg-surface text-ink-soft'
              }`}
            >
              {monthLabel(m).split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      <Card className="border-line bg-surface">
        <CardContent className="p-4 space-y-3">
          {failed ? (
            <p className="text-sm text-ink-soft text-center py-2">Connect to internet to view.</p>
          ) : !s ? (
            <p className="text-sm text-ink-soft text-center py-2">Loading…</p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">{monthLabel(month)}</span>
                {s.status === 'closed' ? (
                  <span className="text-xs font-bold text-success flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5" /> Settled
                  </span>
                ) : (
                  <span className="text-xs font-medium text-ink-soft">
                    {month === currentMonth() ? 'Open' : 'Pending'}
                  </span>
                )}
              </div>
              <SettlementBreakdown s={s} who="driver" />
              <p className="text-sm font-bold text-center pt-1 text-ink">
                {balanceWords(s.status === 'closed' ? (s.carried_forward ?? 0) : s.closing_balance, 'driver')}
              </p>
              <Link
                href="/driver/statement"
                className="block text-center text-xs font-bold text-navy dark:text-gold pt-1"
              >
                Full Details &rarr;
              </Link>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
