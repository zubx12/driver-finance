'use client';

/**
 * AdminLiveBanner.tsx
 *
 * Overview helpers:
 *  - AdminLiveBanner: compact refresh strip shown at top ONLY when live data syncs.
 *  - AdminComplianceCard: solid white Card rendered at the bottom of Overview showing
 *    active-driver Danger / Reminder alerts in the same card language as KPIs & charts.
 */

import Link from 'next/link';
import { RefreshCw, ShieldAlert, AlertTriangle, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAdminRealtime } from '@/lib/realtime/AdminRealtimeContext';

interface Props {
  /** Reloads the dashboard figures (they are loaded in the browser). */
  onRefresh: () => void;
}

export function AdminLiveBanner({ onRefresh }: Props) {
  const { hasNewData, dismiss } = useAdminRealtime();

  if (!hasNewData) return null;

  return (
    <div className="animate-slide-down flex items-center justify-between gap-3 bg-surface dark:bg-slate-900 border border-navy/30 dark:border-slate-700 rounded-xl px-4 py-3 text-sm shadow-xs">
      <div className="flex items-center gap-2 text-navy dark:text-slate-100 font-medium">
        <RefreshCw className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
        New driver data synced — click to refresh totals
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => { dismiss(); onRefresh(); }}
          className="text-xs font-semibold bg-navy text-white px-3 py-1.5 rounded-lg hover:bg-navy-deep cursor-pointer"
        >
          Refresh
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="text-xs text-navy dark:text-gold hover:underline px-2 cursor-pointer"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

export function AdminComplianceCard() {
  const { complianceAlerts, dangerAlertCount, warningAlertCount } = useAdminRealtime();

  if (complianceAlerts.length === 0) return null;

  const hasDanger = dangerAlertCount > 0;
  const shownAlerts = complianceAlerts.slice(0, 6);

  return (
    <Card
      style={{ animationDelay: '260ms' }}
      className="animate-enter-up border-line bg-surface dark:bg-slate-900 dark:border-slate-800"
    >
      <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3 border-b border-line dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div
            className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
              hasDanger
                ? 'bg-red-50 dark:bg-red-950/30'
                : 'bg-amber-50 dark:bg-amber-950/30'
            }`}
          >
            {hasDanger ? (
              <ShieldAlert className="h-5 w-5 text-danger dark:text-red-400" strokeWidth={1.75} />
            ) : (
              <AlertTriangle className="h-5 w-5 text-gold" strokeWidth={1.75} />
            )}
          </div>
          <div>
            <CardTitle className="text-base font-semibold text-ink dark:text-white">
              Active Driver Compliance
            </CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {dangerAlertCount > 0 && (
                <span className="font-semibold text-danger dark:text-red-400">
                  {dangerAlertCount} Danger
                </span>
              )}
              {dangerAlertCount > 0 && warningAlertCount > 0 && ' · '}
              {warningAlertCount > 0 && (
                <span className="font-semibold text-warning dark:text-gold">
                  {warningAlertCount} Reminder{warningAlertCount > 1 ? 's' : ''}
                </span>
              )}
              {' '}· Active drivers only
            </p>
          </div>
        </div>

        <Link
          href="/admin/drivers"
          className="inline-flex items-center gap-1 text-xs font-semibold text-navy dark:text-gold hover:underline shrink-0"
        >
          View active drivers
          <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
        </Link>
      </CardHeader>

      <CardContent className="p-0 divide-y divide-line dark:divide-slate-800">
        {shownAlerts.map((alert) => {
          const isDanger = alert.severity === 'danger';
          return (
            <Link
              key={alert.id}
              href={alert.href}
              className="group flex items-center justify-between gap-4 px-6 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-ink dark:text-white">
                    {alert.driverName}
                  </span>
                  {alert.vehiclePlate && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      · {alert.vehiclePlate}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {alert.title} — {alert.detail}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold uppercase ${
                    isDanger
                      ? 'bg-red-100 text-danger dark:bg-red-950/60 dark:text-red-400'
                      : 'bg-amber-100 text-warning dark:bg-amber-950/60 dark:text-gold'
                  }`}
                >
                  {isDanger ? 'Danger' : 'Reminder'}
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-navy dark:group-hover:text-gold" strokeWidth={1.75} />
              </div>
            </Link>
          );
        })}

        {complianceAlerts.length > shownAlerts.length && (
          <div className="px-6 py-3 bg-canvas dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
            +{complianceAlerts.length - shownAlerts.length} more alerts — open the notification bell (Reminders tab) to review all.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
