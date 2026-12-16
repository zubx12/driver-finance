# System Design — Driver Revenue & Expense Tracker

> Preserved from the root `design.md` and updated for the two-role **Admin + Driver** architecture (Partner portal removed).

**Type:** Standalone PWA + Web Dashboard
**Stack:** Next.js (App Router, TypeScript) + Tailwind CSS + Supabase (Postgres, Auth, Storage, Realtime) + Dexie.js (Driver offline queue)
**Scale target:** 100+ drivers logging daily from mobile phones with intermittent connectivity
**Currency:** SAR (`numeric(10,2)` / `numeric(12,2)` in Postgres)

---

## 1. Modules & Roles

| Module | Role | Scope | Platform |
|---|---|---|---|
| **Driver App (`/driver`)** | `driver` | Own entries only. Log rides/expenses (mandatory receipt photo), cash handovers, collect own vouchers, edit same-day only. | Mobile PWA (offline-first) |
| **Admin Portal (`/admin`)** | `admin` | Full company access: vehicles, drivers, compensation terms, inbox reviews, driver settlements, payouts, reports, month-end close, audit log. | Responsive Web |

- Accounts are **admin-created only** (no self-registration).
- Roles live strictly in Supabase `app_metadata` (`role: 'admin' | 'driver'`), enforced by Postgres RLS and Next.js proxy middleware.

---

## 2. Core Data Flow

1. **Daily Field Entry (Driver PWA):** Rides (`Cash` / `Voucher`) and Expenses (mandatory `receipt_image_url`, `paid_by` = `driver`/`company`/`office`) + Cash Handovers write to IndexedDB (`DriverFinanceDB`) and sync idempotently to Supabase.
2. **Rollup & Audit:** Triggers update `daily_summary` on every ride/expense change and record all mutations in immutable `audit_log`.
3. **Driver Pay & Company Net:** Monthly runs (`salary_calculations` + `driver_pay_calculations`) calculate commission or fixed salary + bonus per driver segment, deducting expenses to yield Company Net.
4. **Driver Monthly Settlement & Month-End Close:** Reconciles cash collected, driver-paid expenses, driver pay, and confirmed handovers into `driver_settlements`, then locks the month via `month_closes`.
