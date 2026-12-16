'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDriver } from '@/contexts/DriverContext';
import { currentMonth, monthLabel, previousMonth } from '@/lib/data/settlements';
import { driverStatementCsv, fetchDriverStatement, type DriverStatement } from '@/lib/data/reports';
import { downloadCsv } from '@/lib/csv';
import { DriverStatementView } from '@/components/reports/DriverStatementView';

export default function DriverStatementPage() {
  const { driverId, driverName } = useDriver();
  const [month, setMonth] = useState(previousMonth());
  const [st, setSt] = useState<DriverStatement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!driverId) return;
    let current = true;
    fetchDriverStatement(driverId, month)
      .then((s) => {
        if (current) {
          setSt(s);
          setFailed(false);
        }
      })
      .catch(() => {
        if (current) {
          setSt(null);
          setFailed(true);
        }
      });
    return () => {
      current = false;
    };
  }, [driverId, month]);

  const shown = st && st.settlement.period_start.startsWith(month) ? st : null;

  return (
    <div className="flex flex-col min-h-screen bg-canvas dark:bg-zinc-950 print:bg-white">
      <header className="flex items-center h-14 px-4 border-b border-line bg-surface dark:bg-zinc-950 sticky top-0 z-10 print:hidden">
        <Link href="/driver/cash" className="mr-3 p-1 text-ink-soft hover:text-ink">
          <ArrowLeft className="h-6 w-6" />
        </Link>
        <h1 className="font-bold text-lg text-ink">My Statement</h1>
      </header>

      <main className="flex-1 p-4 space-y-4 print:p-0">
        <div className="flex items-center gap-2 print:hidden">
          {[previousMonth(), currentMonth()].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonth(m)}
              className={`text-sm font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${
                m === month
                  ? 'bg-navy text-white border-navy'
                  : 'border-line bg-surface text-ink-soft'
              }`}
            >
              {monthLabel(m)}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!shown}
              className="h-9 px-2.5"
              onClick={() =>
                shown &&
                downloadCsv(
                  `statement-${month}.csv`,
                  driverStatementCsv(shown, driverName || 'Driver'),
                )
              }
            >
              <Download className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!shown}
              className="h-9 px-2.5"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {failed ? (
          <p className="text-sm text-ink-soft text-center py-10">Connect to internet to view.</p>
        ) : !shown ? (
          <p className="text-sm text-ink-soft text-center py-10">Loading…</p>
        ) : (
          <div className="bg-surface rounded-2xl border border-line p-4 print:border-0 print:p-0">
            <DriverStatementView st={shown} driverName={driverName || 'Driver'} who="driver" />
          </div>
        )}
      </main>
    </div>
  );
}
