/**
 * use-realtime-admin.ts
 *
 * Subscribes to Supabase Realtime changes for the Admin portal:
 *  - Tracks new driver logs across rides, expenses, cash handovers, and correction requests
 *    so they appear in the header Notification Bell without cluttering Overview.
 *  - Flags `hasNewData` when `daily_summary` changes so the admin can refresh KPI totals on demand.
 */

'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { primeAdminCounts, type AdminCounts } from '@/lib/data/adminCounts';
import { formatSar } from '@/lib/format';

export type NotificationKind = 'ride' | 'expense' | 'handover' | 'correction';

export interface AdminNotification {
  id: string;
  kind: NotificationKind;
  driverName: string;
  amount: number | null;
  createdAt: string;
  summary: string;
  href: string;
}

const SEEN_STORAGE_KEY = 'admin_notifications_seen_at';
const MAX_ITEMS = 20;

export const RECENT_RIDE_SELECT =
  'id, amount, ride_date, payment_method, created_at, drivers(name), vehicles(plate_number)';
const RECENT_EXPENSE_SELECT =
  'id, amount, category, expense_date, payment_method, created_at, drivers(name), vehicles!vehicle_id(plate_number)';
const RECENT_HANDOVER_SELECT =
  'id, amount, handover_date, method, status, created_at, drivers(name)';
const RECENT_CORRECTION_SELECT =
  'id, record_type, reason, status, created_at, drivers(name)';

interface JoinedName { name: string }
interface JoinedPlate { plate_number: string }

interface RideRow {
  id: string;
  amount: number;
  ride_date: string;
  payment_method: string;
  created_at: string;
  drivers: JoinedName | JoinedName[] | null;
  vehicles: JoinedPlate | JoinedPlate[] | null;
}

interface ExpenseRow {
  id: string;
  amount: number;
  category: string;
  expense_date: string;
  payment_method: string;
  created_at: string;
  drivers: JoinedName | JoinedName[] | null;
  vehicles: JoinedPlate | JoinedPlate[] | null;
}

interface HandoverRow {
  id: string;
  amount: number;
  handover_date: string;
  method: string;
  status: string;
  created_at: string;
  drivers: JoinedName | JoinedName[] | null;
}

interface CorrectionRow {
  id: string;
  record_type: string;
  reason: string;
  status: string;
  created_at: string;
  drivers: JoinedName | JoinedName[] | null;
}

const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

const fmtMoney = formatSar;

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function mapRideNotification(r: unknown): AdminNotification {
  const row = r as RideRow;
  const parts = [
    fmtMoney(Number(row.amount)),
    row.payment_method === 'Voucher' ? 'voucher' : row.payment_method.toLowerCase(),
    one(row.vehicles)?.plate_number,
    row.ride_date ? `ride on ${shortDate(row.ride_date)}` : null,
  ].filter(Boolean);

  return {
    id: `ride:${row.id}`,
    kind: 'ride',
    driverName: one(row.drivers)?.name ?? 'Unknown Driver',
    amount: Number(row.amount),
    createdAt: row.created_at,
    summary: parts.join(' · '),
    href: '/admin/reports?tab=daily',
  };
}

export function mapExpenseNotification(r: unknown): AdminNotification {
  const row = r as ExpenseRow;
  const parts = [
    `${row.category} · ${fmtMoney(Number(row.amount))}`,
    one(row.vehicles)?.plate_number ?? 'Company/Driver',
    row.expense_date ? `on ${shortDate(row.expense_date)}` : null,
  ].filter(Boolean);

  return {
    id: `expense:${row.id}`,
    kind: 'expense',
    driverName: one(row.drivers)?.name ?? 'Unknown Driver',
    amount: Number(row.amount),
    createdAt: row.created_at,
    summary: parts.join(' · '),
    href: '/admin/inbox?tab=expenses',
  };
}

export function mapHandoverNotification(r: unknown): AdminNotification {
  const row = r as HandoverRow;
  const methodLabel = row.method === 'bank_transfer' ? 'bank transfer' : 'cash handover';
  const parts = [
    `${fmtMoney(Number(row.amount))} · ${methodLabel}`,
    row.handover_date ? `on ${shortDate(row.handover_date)}` : null,
  ].filter(Boolean);

  return {
    id: `handover:${row.id}`,
    kind: 'handover',
    driverName: one(row.drivers)?.name ?? 'Unknown Driver',
    amount: Number(row.amount),
    createdAt: row.created_at,
    summary: parts.join(' · '),
    href: '/admin/inbox?tab=handovers',
  };
}

export function mapCorrectionNotification(r: unknown): AdminNotification {
  const row = r as CorrectionRow;
  return {
    id: `correction:${row.id}`,
    kind: 'correction',
    driverName: one(row.drivers)?.name ?? 'Unknown Driver',
    amount: null,
    createdAt: row.created_at,
    summary: `${row.record_type} correction: ${row.reason}`,
    href: '/admin/inbox?tab=corrections',
  };
}

export type AlertSeverity = 'warning' | 'danger';

export interface ComplianceAlert {
  id: string;
  code: 'NO_RIDES_3D' | 'NO_RIDES_5D' | 'MISSING_RECEIPT' | 'PENDING_EXPENSE_REVIEW' | 'MISSING_PAY_TERMS' | string;
  severity: AlertSeverity;
  driverId: string;
  driverName: string;
  driverCode: string;
  driverPhone: string | null;
  hasPush: boolean;
  vehiclePlate: string | null;
  daysMissing: number | null;
  lastRideDate: string | null;
  title: string;
  detail: string;
  href: string;
  createdAt: string;
}

export interface AdminRealtimeState {
  hasNewData: boolean;
  notifications: AdminNotification[];
  complianceAlerts: ComplianceAlert[];
  dangerAlertCount: number;
  warningAlertCount: number;
  unreadCount: number;
  lastSeenAt: string;
  pendingCorrectionCount: number;
  isConnected: boolean;
  dismiss: () => void;
  markAllRead: () => void;
}

function readInitialSeenAt(): string {
  if (typeof window === 'undefined') return new Date().toISOString();
  const stored = window.localStorage.getItem(SEEN_STORAGE_KEY);
  if (stored) return stored;
  // First visit: treat items older than 24h as already seen so legacy rows don't flood the badge.
  const fallback = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  window.localStorage.setItem(SEEN_STORAGE_KEY, fallback);
  return fallback;
}

interface ComplianceAlertRow {
  id: string;
  code: string;
  severity: AlertSeverity;
  driver_id: string;
  driver_name: string;
  driver_code: string;
  driver_phone?: string | null;
  has_push?: boolean;
  vehicle_plate: string | null;
  days_missing: number | null;
  last_ride_date: string | null;
  title: string;
  detail: string;
  href: string;
  created_at: string;
}

function mapComplianceAlert(r: ComplianceAlertRow): ComplianceAlert {
  return {
    id: r.id,
    code: r.code,
    severity: r.severity === 'danger' ? 'danger' : 'warning',
    driverId: r.driver_id,
    driverName: r.driver_name,
    driverCode: r.driver_code,
    driverPhone: r.driver_phone ?? null,
    hasPush: Boolean(r.has_push),
    vehiclePlate: r.vehicle_plate,
    daysMissing: r.days_missing,
    lastRideDate: r.last_ride_date,
    title: r.title,
    detail: r.detail,
    href: r.href,
    createdAt: r.created_at,
  };
}

export function useRealtimeAdmin(): AdminRealtimeState {
  const [hasNewData, setHasNewData] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [complianceAlerts, setComplianceAlerts] = useState<ComplianceAlert[]>([]);
  const [lastSeenAt, setLastSeenAt] = useState<string>('');
  const [pendingCorrectionCount, setPendingCorrectionCount] = useState(0);
  const [isConnected, setIsConnected] = useState(false);

  const dismiss = useCallback(() => setHasNewData(false), []);

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    setLastSeenAt(now);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SEEN_STORAGE_KEY, now);
    }
  }, []);

  const prepend = useCallback((item: AdminNotification) => {
    setNotifications((prev) =>
      [item, ...prev.filter((x) => x.id !== item.id)]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, MAX_ITEMS)
    );
  }, []);

  useEffect(() => {
    const supabase = createClient();

    async function refreshAlerts() {
      const { data: alertRows, error } = await supabase.rpc('get_admin_compliance_alerts');
      if (!error && Array.isArray(alertRows)) {
        setComplianceAlerts((prev) => {
          const prevByDriver = new Map(
            prev.map((p) => [p.driverId, { driverPhone: p.driverPhone, hasPush: p.hasPush }])
          );
          return (alertRows as ComplianceAlertRow[]).map((row) => {
            const mapped = mapComplianceAlert(row);
            const cached = prevByDriver.get(mapped.driverId);
            if (!row.driver_phone && cached) {
              mapped.driverPhone = cached.driverPhone;
              mapped.hasPush = cached.hasPush;
            }
            return mapped;
          });
        });
      }
    }

    async function fetchInitial() {
      const res = await fetch('/api/admin/realtime-bootstrap').catch(() => null);
      if (res?.ok) {
        const boot = (await res.json()) as {
          rides?: unknown[];
          expenses?: unknown[];
          handovers?: unknown[];
          corrections?: unknown[];
          pendingCorrectionCount?: number;
          alerts?: ComplianceAlertRow[];
          counts?: AdminCounts | null;
        };

        const merged: AdminNotification[] = [
          ...(boot.rides ?? []).map(mapRideNotification),
          ...(boot.expenses ?? []).map(mapExpenseNotification),
          ...(boot.handovers ?? []).map(mapHandoverNotification),
          ...(boot.corrections ?? []).map(mapCorrectionNotification),
        ]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, MAX_ITEMS);

        setLastSeenAt(readInitialSeenAt());
        setNotifications(merged);
        setPendingCorrectionCount(boot.pendingCorrectionCount ?? 0);
        if (Array.isArray(boot.alerts)) {
          setComplianceAlerts(boot.alerts.map(mapComplianceAlert));
        }
        if (boot.counts) {
          primeAdminCounts(boot.counts);
        }
        return;
      }

      const [ridesRes, expensesRes, handoversRes, correctionsRes, corrCountRes, alertsRes] = await Promise.all([
        supabase.from('rides').select(RECENT_RIDE_SELECT).order('created_at', { ascending: false }).limit(8),
        supabase.from('expenses').select(RECENT_EXPENSE_SELECT).order('created_at', { ascending: false }).limit(8),
        supabase.from('cash_handovers').select(RECENT_HANDOVER_SELECT).order('created_at', { ascending: false }).limit(6),
        supabase
          .from('correction_requests')
          .select(RECENT_CORRECTION_SELECT)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase.from('correction_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.rpc('get_admin_compliance_alerts'),
      ]);

      const merged: AdminNotification[] = [
        ...(ridesRes.data ?? []).map(mapRideNotification),
        ...(expensesRes.data ?? []).map(mapExpenseNotification),
        ...(handoversRes.data ?? []).map(mapHandoverNotification),
        ...(correctionsRes.data ?? []).map(mapCorrectionNotification),
      ]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, MAX_ITEMS);

      setLastSeenAt(readInitialSeenAt());
      setNotifications(merged);
      setPendingCorrectionCount(corrCountRes.count ?? 0);
      if (!alertsRes.error && Array.isArray(alertsRes.data)) {
        setComplianceAlerts((alertsRes.data as ComplianceAlertRow[]).map(mapComplianceAlert));
      }
    }

    fetchInitial();

    const channel = supabase
      .channel('admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_summary' }, () => {
        setHasNewData(true);
        refreshAlerts();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rides' }, async (payload) => {
        const row = payload.new as { id: string };
        const { data } = await supabase.from('rides').select(RECENT_RIDE_SELECT).eq('id', row.id).maybeSingle();
        if (data) {
          prepend(mapRideNotification(data));
          setHasNewData(true);
        }
        refreshAlerts();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'expenses' }, async (payload) => {
        const row = payload.new as { id: string };
        const { data } = await supabase.from('expenses').select(RECENT_EXPENSE_SELECT).eq('id', row.id).maybeSingle();
        if (data) {
          prepend(mapExpenseNotification(data));
          setHasNewData(true);
        }
        refreshAlerts();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cash_handovers' }, async (payload) => {
        const row = payload.new as { id: string };
        const { data } = await supabase.from('cash_handovers').select(RECENT_HANDOVER_SELECT).eq('id', row.id).maybeSingle();
        if (data) prepend(mapHandoverNotification(data));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'correction_requests' }, async (payload) => {
        setPendingCorrectionCount((c) => c + 1);
        const row = payload.new as { id: string };
        const { data } = await supabase.from('correction_requests').select(RECENT_CORRECTION_SELECT).eq('id', row.id).maybeSingle();
        if (data) prepend(mapCorrectionNotification(data));
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'correction_requests', filter: 'status=neq.pending' },
        () => {
          setPendingCorrectionCount((c) => Math.max(0, c - 1));
        }
      )
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [prepend]);

  const seenTime = lastSeenAt ? new Date(lastSeenAt).getTime() : Number.MAX_SAFE_INTEGER;
  const unreadCount = notifications.filter((n) => new Date(n.createdAt).getTime() > seenTime).length;
  const dangerAlertCount = complianceAlerts.filter((a) => a.severity === 'danger').length;
  const warningAlertCount = complianceAlerts.filter((a) => a.severity === 'warning').length;

  return {
    hasNewData,
    notifications,
    complianceAlerts,
    dangerAlertCount,
    warningAlertCount,
    unreadCount,
    lastSeenAt,
    pendingCorrectionCount,
    isConnected,
    dismiss,
    markAllRead,
  };
}
