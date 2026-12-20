'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Car,
  Receipt,
  Wallet,
  AlertCircle,
  AlertTriangle,
  ShieldAlert,
  Radio,
  CheckCheck,
  ArrowRight,
  BellRing,
  MessageCircle,
  Check,
} from 'lucide-react';
import { useAdminRealtime } from '@/lib/realtime/AdminRealtimeContext';
import type { AdminNotification, ComplianceAlert, NotificationKind } from '@/lib/realtime/use-realtime-admin';
import { useToast } from '@/components/ui/ToastProvider';
import { whatsappPhoneDigits } from '@/lib/push/whatsapp';

type FilterTab = 'all' | 'alerts' | NotificationKind;

const KIND_META: Record<
  NotificationKind,
  { icon: typeof Car; badgeCls: string; label: string }
> = {
  ride: {
    icon: Car,
    badgeCls: 'bg-navy/10 text-navy dark:bg-slate-800 dark:text-gold',
    label: 'Ride',
  },
  expense: {
    icon: Receipt,
    badgeCls: 'bg-red-50 text-danger dark:bg-red-950/40 dark:text-red-400',
    label: 'Expense',
  },
  handover: {
    icon: Wallet,
    badgeCls: 'bg-emerald-50 text-success dark:bg-emerald-950/40 dark:text-emerald-400',
    label: 'Handover',
  },
  correction: {
    icon: AlertCircle,
    badgeCls: 'bg-amber-50 text-warning dark:bg-amber-950/40 dark:text-gold',
    label: 'Correction',
  },
};

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

export function AdminNotificationBell() {
  const {
    notifications,
    complianceAlerts,
    dangerAlertCount,
    unreadCount,
    lastSeenAt,
    pendingCorrectionCount,
    isConnected,
    markAllRead,
  } = useAdminRealtime();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const handleSendPush = async (alert: ComplianceAlert) => {
    if (sendingId) return;
    setSendingId(alert.id);
    try {
      const msgBody =
        alert.daysMissing && alert.daysMissing >= 1
          ? `Assalamu Alaikum ${alert.driverName}, please add your rides for the last ${alert.daysMissing} days.`
          : `Assalamu Alaikum ${alert.driverName}, please update today's rides and expenses in the app.`;
      const res = await fetch('/api/admin/notify-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: alert.driverId,
          title: 'Ride Entry Reminder',
          body: msgBody,
          url: '/driver/add-ride',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        sent?: number;
        configured?: boolean;
        error?: string;
      };
      if (!res.ok) {
        toast.error('Push Failed', json.error || 'Could not send reminder.');
        return;
      }
      if (json.configured === false) {
        toast.error('Push Not Configured', 'Add VAPID keys in environment variables.');
        return;
      }
      if ((json.sent ?? 0) > 0) {
        setSentIds((prev) => ({ ...prev, [alert.id]: true }));
        toast.success('Reminder Sent', `Push notification sent to ${alert.driverName}.`);
      } else {
        toast.info(
          'No Active Phone Subscription',
          `${alert.driverName} has not turned on alerts yet. Use WhatsApp Remind instead.`
        );
      }
    } catch {
      toast.error('Network Error', 'Could not send reminder.');
    } finally {
      setSendingId(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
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

  const seenTime = lastSeenAt ? new Date(lastSeenAt).getTime() : Number.MAX_SAFE_INTEGER;
  const totalBadge = unreadCount + complianceAlerts.length + (unreadCount === 0 && pendingCorrectionCount > 0 ? pendingCorrectionCount : 0);
  const filtered: AdminNotification[] =
    filter === 'all' || filter === 'alerts'
      ? notifications
      : notifications.filter((n) => n.kind === filter);

  const filterTabs: { key: FilterTab; label: string; count?: number }[] = [
    { key: 'all', label: 'All' },
    { key: 'alerts', label: 'Reminders', count: complianceAlerts.length },
    { key: 'ride', label: 'Rides' },
    { key: 'expense', label: 'Expenses' },
    { key: 'handover', label: 'Handovers' },
  ];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-navy hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
      >
        <Bell className="h-5 w-5" strokeWidth={1.75} />
        {totalBadge > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full text-[11px] font-bold flex items-center justify-center border-2 border-surface dark:border-slate-950 ${
              dangerAlertCount > 0 ? 'bg-danger text-white' : 'bg-gold text-navy'
            }`}
          >
            {totalBadge > 99 ? '99+' : totalBadge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Activity notifications"
          className="animate-in fade-in-0 zoom-in-95 duration-150 origin-top-right absolute right-0 mt-2 w-[360px] sm:w-[440px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface shadow-xl dark:border-slate-800 dark:bg-slate-950 z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line dark:border-slate-800 bg-canvas dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-navy dark:text-white">Notifications &amp; Alerts</h2>
              {isConnected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-success dark:text-emerald-400">
                  <Radio className="h-3 w-3" strokeWidth={1.75} />
                  LIVE
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-xs font-semibold text-navy dark:text-gold hover:underline cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" strokeWidth={1.75} />
                Mark logs read
              </button>
            )}
          </div>

          {/* Pending Correction Alert Strip */}
          {pendingCorrectionCount > 0 && (
            <Link
              href="/admin/inbox?tab=corrections"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 text-xs font-semibold text-warning dark:text-gold hover:bg-amber-100/70"
            >
              <span>
                {pendingCorrectionCount} correction request{pendingCorrectionCount > 1 ? 's' : ''} awaiting review
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            </Link>
          )}

          {/* Filter Pills */}
          <div className="flex gap-1 overflow-x-auto px-3 py-2 border-b border-line dark:border-slate-800 bg-surface dark:bg-slate-950">
            {filterTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  filter === t.key
                    ? 'bg-navy text-white'
                    : 'text-ink-soft hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900'
                }`}
              >
                <span>{t.label}</span>
                {t.count && t.count > 0 ? (
                  <span
                    className={`rounded-full px-1.5 text-[10px] font-bold ${
                      filter === t.key
                        ? 'bg-gold text-navy'
                        : dangerAlertCount > 0
                        ? 'bg-red-100 text-danger dark:bg-red-950/50 dark:text-red-400'
                        : 'bg-amber-100 text-warning dark:bg-amber-950/50 dark:text-gold'
                    }`}
                  >
                    {t.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {/* Alerts / Feed List */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-line dark:divide-slate-800">
            {filter === 'alerts' ? (
              complianceAlerts.length === 0 ? (
                <div className="py-10 px-4 text-center text-sm text-ink-soft dark:text-slate-400">
                  All active drivers are up to date on rides and expense receipts.
                </div>
              ) : (
                complianceAlerts.map((alert) => {
                  const isDanger = alert.severity === 'danger';
                  const waDigits = whatsappPhoneDigits(alert.driverPhone);
                  const waText = encodeURIComponent(
                    alert.daysMissing && alert.daysMissing >= 1
                      ? `Assalamu Alaikum ${alert.driverName}, please enter your rides in Driver Finance for the last ${alert.daysMissing} days.`
                      : `Assalamu Alaikum ${alert.driverName}, please check Driver Finance: ${alert.title}.`
                  );
                  const isSending = sendingId === alert.id;
                  const isSent = Boolean(sentIds[alert.id]);

                  return (
                    <div
                      key={alert.id}
                      className={`px-4 py-3 ${
                        isDanger ? 'bg-red-50/40 dark:bg-red-950/15' : 'bg-amber-50/30 dark:bg-amber-950/10'
                      }`}
                    >
                      <Link
                        href={alert.href}
                        onClick={() => setOpen(false)}
                        className="flex items-start gap-3 hover:opacity-90"
                      >
                        <div
                          className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            isDanger
                              ? 'bg-red-100 text-danger dark:bg-red-950/50 dark:text-red-400'
                              : 'bg-amber-100 text-warning dark:bg-amber-950/50 dark:text-gold'
                          }`}
                        >
                          {isDanger ? (
                            <ShieldAlert className="h-5 w-5" strokeWidth={1.75} />
                          ) : (
                            <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-ink dark:text-white truncate">
                              {alert.driverName}
                              {alert.vehiclePlate && (
                                <span className="ml-1.5 text-xs font-normal text-ink-soft">
                                  · {alert.vehiclePlate}
                                </span>
                              )}
                            </p>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                isDanger
                                  ? 'bg-red-100 text-danger dark:bg-red-950/50 dark:text-red-400'
                                  : 'bg-amber-100 text-warning dark:bg-amber-950/50 dark:text-gold'
                              }`}
                            >
                              {isDanger ? 'Danger' : 'Reminder'}
                            </span>
                          </div>
                          <p
                            className={`text-xs font-medium mt-0.5 ${
                              isDanger ? 'text-danger dark:text-red-400' : 'text-warning dark:text-gold'
                            }`}
                          >
                            {alert.title}
                          </p>
                          <p className="text-xs text-ink-soft dark:text-slate-400 mt-0.5">{alert.detail}</p>
                        </div>
                      </Link>

                      {/* 1-Tap Push & WhatsApp Reminder Actions */}
                      <div className="mt-2 pl-12 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSendPush(alert)}
                          disabled={!alert.hasPush || isSending}
                          title={
                            alert.hasPush
                              ? 'Send push notification to driver phone'
                              : 'Driver has not enabled phone alerts yet'
                          }
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                            isSent
                              ? 'bg-emerald-50 text-success border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800'
                              : alert.hasPush
                                ? 'bg-navy text-white border-navy hover:opacity-90 cursor-pointer'
                                : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:text-slate-500 dark:border-slate-700 cursor-not-allowed'
                          }`}
                        >
                          {isSent ? (
                            <>
                              <Check className="h-3 w-3" />
                              Push Sent
                            </>
                          ) : (
                            <>
                              <BellRing className="h-3 w-3" />
                              {isSending ? 'Sending…' : alert.hasPush ? 'Send Push' : 'No Push'}
                            </>
                          )}
                        </button>

                        {waDigits && (
                          <a
                            href={`https://wa.me/${waDigits}?text=${waText}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp Remind
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              <>
                {/* Show top compliance alerts inline at the top of 'All' when active */}
                {filter === 'all' && complianceAlerts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilter('alerts')}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-semibold cursor-pointer ${
                      dangerAlertCount > 0
                        ? 'bg-red-50 text-danger dark:bg-red-950/30 dark:text-red-400 hover:bg-red-100/70'
                        : 'bg-amber-50 text-warning dark:bg-amber-950/30 dark:text-gold hover:bg-amber-100/70'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {dangerAlertCount > 0 ? (
                        <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      )}
                      {complianceAlerts.length} active driver reminder{complianceAlerts.length > 1 ? 's' : ''} (3+ day missing rides / receipts)
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  </button>
                )}

                {filtered.length === 0 ? (
                  <div className="py-10 px-4 text-center text-sm text-ink-soft dark:text-slate-400">
                    No {filter === 'all' ? 'recent activity logs' : `${filter} logs`} yet.
                  </div>
                ) : (
                  filtered.map((item) => {
                    const meta = KIND_META[item.kind];
                    const Icon = meta.icon;
                    const isUnread = new Date(item.createdAt).getTime() > seenTime;
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        onClick={() => {
                          markAllRead();
                          setOpen(false);
                        }}
                        className={`flex items-start gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                          isUnread ? 'bg-navy/[0.03] dark:bg-slate-900/40' : ''
                        }`}
                      >
                        <div
                          className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${meta.badgeCls}`}
                        >
                          <Icon className="h-5 w-5" strokeWidth={1.75} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-ink dark:text-white truncate">
                              {item.driverName}
                            </p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isUnread && <span className="h-2 w-2 rounded-full bg-gold" aria-label="Unread" />}
                              <span
                                className="text-[11px] text-ink-soft dark:text-slate-400"
                                title={new Date(item.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}
                              >
                                {timeAgo(item.createdAt)}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-ink-soft dark:text-slate-400 mt-0.5 line-clamp-2">
                            <span className="font-medium text-navy dark:text-gold">{meta.label}:</span> {item.summary}
                          </p>
                        </div>
                      </Link>
                    );
                  })
                )}
              </>
            )}
          </div>

          {/* Footer Links */}
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-line dark:border-slate-800 bg-canvas dark:bg-slate-900 text-xs font-semibold">
            <Link
              href="/admin/reports?tab=daily"
              onClick={() => setOpen(false)}
              className="text-navy dark:text-gold hover:underline"
            >
              Daily Entries
            </Link>
            <Link
              href="/admin/audit"
              onClick={() => setOpen(false)}
              className="text-ink-soft hover:text-navy dark:text-slate-400 dark:hover:text-white"
            >
              Full Audit Log →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
