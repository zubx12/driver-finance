# Plan: Remove Partner Portal & Unify Corporate UI (10 Days)

Goal: Remove all Partner portal routes, equity-split logic, and partner tables; simplify into a clean **Admin + Driver** system using the corporate UI standards in [design.md](../design.md).

## Target Financial Model
- `Company Net = Revenue − Vehicle Expenses − Company/Charged Expenses + Adjustments − Driver Pay`
- Keep: `driver_compensation`, `driver_pay_calculations`, `salary_calculations` (vehicle P&L + driver pay, no partner shares), `driver_settlements`, `daily_summary`, `cash_handovers`, `correction_requests`, `audit_log`, `month_closes`, `rides` (with `collect_voucher()` for driver/admin).
- Remove: `partners`, `vehicle_partners`, `salary_calculation_shares`, `settlements`, `partner_voucher_shares`, `partner_settlement_view`, `/partner/*`, and `PortalSwitch`.

---

## Day-by-Day Execution

### Day 1 — Backup, Account Audit & Green Baseline
- Back up database and export any historical `settlements` / `salary_calculation_shares` records.
- Audit `auth.users` for pure `partner` accounts (to disable) vs dual-role `['driver', 'partner']` accounts (strip `'partner'`).
- Fix hardcoded `'2026-10-01'` date in `supabase/tests/database/driver_settlements.test.sql` so `npm run test:db` starts 100% green.

### Day 2 — DB Migration 1: Auth, RLS & Voucher RPC
- Drop all `partner_*` RLS policies and helper functions (`my_partner_id`, `my_partner_vehicle_ids`, `partner_visible_driver_ids`, `partner_linked_on`, `partner_linked_during`, `partner_period_summary`).
- Remove partner branch from `collect_voucher(uuid)` (admin + owning driver only).
- Drop `partner_settlement_view`, `preview_partner_settlement`, `pay_partner_settlement`, `get_partner_vouchers`, `pay_out_voucher_share`.
- Update `scripts/backfill-app-roles.mjs` (or cleanup script) to remove `'partner'` from `app_metadata`.

### Day 3 — DB Migration 2: Payout Engine, Month Close & Reporting RPCs
- Drop `vehicle_partners_total_100` trigger and `_assert_vehicle_split_totals()`.
- Update `_salary_compute()`, `_salary_write()`, and `finalize_salary()` to calculate driver pay & company net without `vehicle_partners`, `salary_calculation_shares`, or `settlements`.
- Replace `set_vehicle_setup(p_vehicle_id, p_splits, p_driver_pay)` with `set_vehicle_driver_pay(p_vehicle_id, p_driver_pay)`.
- Update `_month_close_status()` / `get_month_close_status()` (remove Step 3 partner payouts & `vouchers_owed_to_partners`).
- Update `get_admin_nav_counts()`, `get_vehicle_month_report()`, `get_driver_profile()`, `get_driver_vouchers()`, `get_driver_history()`.

### Day 4 — DB Migration 3: Drop Partner Tables & Update SQL Tests
- Remove audit/delete-guard triggers on `partners`, `vehicle_partners`, `settlements`, `partner_voucher_shares`, `salary_calculation_shares`, and drop those tables.
- Delete `supabase/tests/database/partner_vouchers.test.sql` and update `rls_roles`, `payout_engine`, `reporting`, `monthly_reports`, `month_close`, `admin_nav_counts`, `protect_records`, and `driver_workspace_data` tests.
- Verify `npm run test:db` passes 100%.

### Day 5 — Auth, Middleware, Login & Driver Profile Cleanup
- Narrow `AppRole` in `src/lib/auth/roles.ts` (+ `roles.test.ts`) to `'admin' | 'driver'`.
- Remove `/partner` check from `src/lib/supabase/middleware.ts`.
- Remove Partner tab from `src/app/(auth)/login/page.tsx` and apply corporate `design.md` styling.
- Delete `src/components/PortalSwitch.tsx` and remove it from `src/app/driver/profile/page.tsx`.

### Day 6 — Delete Partner Portal & Partner Data/Service Files
- Delete `src/app/partner/**`.
- Delete `src/contexts/PartnerContext.tsx`, `src/services/partner-service.ts`, `src/types/partner.ts`, `src/lib/realtime/use-realtime-partner.ts`, `src/components/partner/SalaryToast.tsx`, `src/components/PartnerVoucherList.tsx`, `src/lib/data/partners.ts`, `src/lib/data/partnerVouchers.ts`.
- Remove partner helpers from `src/lib/data/vehicles.ts` and clean `dailySummary.ts` / `expenses.ts`.

### Day 7 — Admin API Routes & Navigation Cleanup
- Delete `src/app/api/admin/create-partner/route.ts`, `partners-list/route.ts`, `partners-list-full/route.ts`.
- Refactor `vehicle-splits/route.ts` (driver pay only), `drivers-list-full/route.ts`, `vehicles-list-full/route.ts`, and `export-salary/route.ts`.
- Update `src/app/admin/layout.tsx` (remove `Partners` item) & `src/lib/data/adminCounts.ts`.
- Delete `src/app/admin/partners/**`, `src/app/admin/settlements/page.tsx`, and `src/components/admin/screens/PartnerSettlementsScreen.tsx`.

### Day 8 — Admin Vehicles, Drivers, Vouchers & Corporate UI Alignment
- Simplify `src/app/admin/vehicles/page.tsx`, `[id]/page.tsx`, `[id]/setup/page.tsx` (Driver Assignment + Driver Pay only, no equity split).
- Remove `is_partner` & `vehiclePartners` from `src/app/admin/drivers/page.tsx` and `[id]/page.tsx`.
- Simplify `src/app/admin/vouchers/page.tsx`, `DriverCashVouchers.tsx`, and `DriverClearance.tsx`.
- Align `src/app/globals.css`, `src/components/ui/*`, and Admin/Driver screens to `design.md` tokens (`ink`, `paper`, `route`, `amber`, `red`).

### Day 9 — Month End, Salary Runs, Reports & Audit Log
- Update `src/app/admin/month-end/page.tsx` & `MonthCloseScreen.tsx` (3-step close).
- Update `SalaryRunsScreen.tsx` to show Company Net & Driver Pay cleanly without partner shares.
- Update `src/lib/data/reports.ts`, `VehicleMonthReportView.tsx`, and `AuditEntry.tsx` (remove `Owners`, `Handed to`, and partner `Shares`).

### Day 10 — Docs, Full Verification & Staging Rollout
- Delete `design-system/al-kiswah-partner-portal/` and align `.agents/rules/AGENTS.md`, `ROADMAP.md`, and `docs/*`.
- Run `npx tsc --noEmit`, `npm test`, `npm run test:db`, `npx eslint src`, and `npm run build`.
- Deploy to staging, run role cleanup, and smoke-test all Admin & Driver workflows (including offline sync).
