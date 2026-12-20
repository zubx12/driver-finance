'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, Car, Menu, ClipboardList, LogOut, Inbox, Ticket, Wallet, BarChart3, Calendar, PanelLeftClose, PanelLeftOpen, type LucideIcon } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAdminCounts, type AdminCounts } from '@/lib/data/adminCounts';
import { riyadhToday } from '@/lib/dates';
import { AdminRealtimeProvider } from '@/lib/realtime/AdminRealtimeContext';
import { AdminNotificationBell } from './AdminNotificationBell';
import { AdminQuickSearch } from '@/components/admin/AdminQuickSearch';

// Admin menu (docs/admin-navigation-plan.md): company-wide work in a few
// grouped pages; everything about one driver lives on the driver's page.
// New features become tabs or sections, not new menu items.

interface NavItem { name: string; href: string; icon: LucideIcon; count?: (c: AdminCounts) => number; }
interface NavGroup { label?: string; items: NavItem[]; }

const NAV: NavGroup[] = [
  { items: [
    { name: 'Overview', href: '/admin', icon: LayoutDashboard },
    { name: 'Inbox', href: '/admin/inbox', icon: Inbox, count: c => c.inbox },
  ] },
  { label: 'Manage', items: [
    { name: 'Drivers', href: '/admin/drivers', icon: Users },
    { name: 'Vehicles', href: '/admin/vehicles', icon: Car },
  ] },
  { label: 'Finance', items: [
    { name: 'Vouchers', href: '/admin/vouchers', icon: Ticket, count: c => c.vouchers_outstanding },
    { name: 'Payroll', href: '/admin/payroll', icon: Wallet },
  ] },
  { label: 'Reports', items: [
    { name: 'Reports', href: '/admin/reports', icon: BarChart3 },
  ] },
  { label: 'System', items: [
    { name: 'Audit Log', href: '/admin/audit', icon: ClipboardList },
  ] },
];

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === '/admin') return pathname === '/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}

const SIDEBAR_STORAGE_KEY = 'admin_sidebar_collapsed';
const SIDEBAR_EVENT = 'admin-sidebar-toggle';

function subscribeSidebar(cb: () => void) {
  window.addEventListener(SIDEBAR_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

function getSidebarSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function NavLinks({
  pathname,
  counts,
  collapsed = false,
  onNavigate,
}: {
  pathname: string | null;
  counts: AdminCounts | null;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {NAV.map((group, gi) => (
        <div key={group.label ?? gi} className="space-y-1">
          {group.label && !collapsed && (
            <p className="px-3 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{group.label}</p>
          )}
          {group.label && collapsed && (
            <div className="my-2 border-t border-line/70 dark:border-slate-800" />
          )}
          {group.items.map(item => {
            const active = isActive(pathname, item.href);
            const n = counts && item.count ? item.count(counts) : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? `${item.name}${n > 0 ? ` (${n})` : ''}` : undefined}
                className={`relative flex items-center rounded-lg text-sm font-medium ${
                  collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
                } ${
                  active
                    ? collapsed
                      ? 'bg-navy text-white ring-2 ring-gold/70'
                      : 'bg-navy text-white border-l-4 border-gold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-navy dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white'
                }`}
              >
                <item.icon className={`h-5 w-5 shrink-0 ${active ? 'text-gold' : ''}`} strokeWidth={1.75} />
                {!collapsed && <span className="flex-1 truncate">{item.name}</span>}
                {!collapsed && n > 0 && (
                  <span className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold ${
                    active ? 'bg-gold text-navy' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                  }`}>
                    {n}
                  </span>
                )}
                {collapsed && n > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-gold ring-2 ring-surface dark:ring-slate-950"
                  />
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const collapsed = useSyncExternalStore(subscribeSidebar, getSidebarSnapshot, () => false);
  const counts = useAdminCounts();

  const toggleCollapsed = () => {
    try {
      const next = !collapsed;
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      window.dispatchEvent(new Event(SIDEBAR_EVENT));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  };

  const handleLogout = async () => {
    await createClient().auth.signOut();
    window.location.href = '/login';
  };

  const todayLabel = new Date(`${riyadhToday()}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <AdminRealtimeProvider>
      <div className="flex min-h-screen lg:h-screen lg:overflow-hidden flex-col lg:flex-row bg-canvas dark:bg-slate-950 text-ink dark:text-slate-50 print:block print:h-auto print:overflow-visible print:bg-white print:text-black">
        {/* Sidebar for Desktop */}
        <aside
          className={`hidden lg:flex lg:h-full print:!hidden flex-col border-r border-line bg-surface dark:bg-slate-950 dark:border-slate-800 shrink-0 transition-[width] duration-200 ease-out ${
            collapsed ? 'w-[72px]' : 'w-64'
          }`}
        >
          <div className={`flex h-16 shrink-0 items-center border-b border-line dark:border-slate-800 ${collapsed ? 'justify-center px-2' : 'gap-2.5 px-6'}`}>
            <span className="h-2.5 w-2.5 rounded-full bg-gold shrink-0" />
            {!collapsed && <span className="font-bold text-lg tracking-tight text-navy dark:text-white truncate">Admin Panel</span>}
          </div>
          <nav className={`flex-1 overflow-y-auto ${collapsed ? 'p-2.5' : 'p-4'}`} aria-label="Admin">
            <NavLinks pathname={pathname} counts={counts} collapsed={collapsed} />
          </nav>
          <div className={`border-t border-line dark:border-slate-800 ${collapsed ? 'p-2.5' : 'p-4'}`}>
            <button
              type="button"
              onClick={handleLogout}
              title={collapsed ? 'Sign Out' : undefined}
              aria-label="Sign Out"
              className={`flex w-full items-center rounded-lg text-sm font-medium text-danger hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30 cursor-pointer ${
                collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
              }`}
            >
              <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.75} />
              {!collapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        {/* Mobile header */}
        <header className="flex h-16 items-center justify-between border-b border-line bg-surface px-4 lg:hidden print:!hidden dark:bg-slate-950 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-gold shrink-0" />
            <span className="font-bold text-navy dark:text-white">Admin Panel</span>
          </div>
          <div className="flex items-center gap-2">
            <AdminNotificationBell />
            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2 -mr-2 text-navy dark:text-white" aria-label="Menu" aria-expanded={mobileMenuOpen}>
              <Menu className="h-6 w-6" strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Mobile menu: the same groups as the sidebar */}
        {mobileMenuOpen && (
          <nav className="lg:hidden print:!hidden bg-surface dark:bg-slate-950 border-b border-line dark:border-slate-800 p-4" aria-label="Admin">
            <NavLinks pathname={pathname} counts={counts} onNavigate={() => setMobileMenuOpen(false)} />
            <button
              onClick={handleLogout}
              className="mt-3 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-danger hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <LogOut className="h-5 w-5" strokeWidth={1.75} />
              Sign Out
            </button>
          </nav>
        )}

        <div className="flex-1 flex flex-col min-w-0 lg:h-full lg:overflow-hidden print:h-auto print:overflow-visible">
          {/* Desktop Top Bar with Sidebar Toggle & Notification Bell */}
          <header className="hidden lg:flex print:!hidden h-16 items-center justify-between border-b border-line bg-surface px-6 dark:bg-slate-950 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!collapsed}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-navy hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-5 w-5" strokeWidth={1.75} />
                ) : (
                  <PanelLeftClose className="h-5 w-5" strokeWidth={1.75} />
                )}
              </button>
              <div className="flex items-center gap-2 text-xs font-medium text-ink-soft dark:text-slate-400">
                <Calendar className="h-5 w-5 text-navy dark:text-gold" strokeWidth={1.75} />
                <span>{todayLabel} · Riyadh</span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <AdminQuickSearch />
              <AdminNotificationBell />
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-4 md:p-5 lg:px-6 lg:py-4 print:p-0 print:overflow-visible">
            {children}
          </main>
        </div>
      </div>
    </AdminRealtimeProvider>
  );
}
