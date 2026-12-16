# 7-Day Plan — Custom Calendar Records & Daily Bookings Table (Driver & Vehicle Pages)

> **Goal:** Simplify Admin record viewing on both **Driver** (`/admin/drivers/[id]`) and **Vehicle** (`/admin/vehicles/[id]`) pages by removing the yearly/12-month clutter table, adding a shared **Custom Calendar Date Range** selector (`From` – `To` + quick presets), showing a clean **Period Summary + Daily Bookings & Ride Payments Table**, and adding one-click **Save / Export (CSV & Print/PDF)** support.

---

## Target UX Design (Simple & Corporate)

1. **Remove Yearly Clutter:**
   - Remove the `Last 12 months` rolling yearly table and redundant comparison table from `DriverOverview.tsx`.
2. **One Shared Custom Calendar Range Bar (`DateRangePicker`):**
   - Quick presets: **This Month** | **Last Month** | **Last 7 Days** | **Custom Range**
   - Native clean `From` date & `To` date calendar inputs + **Apply** (defaults to `This Month` in Asia/Riyadh time).
   - Paired with **Save CSV** and **Print / Save PDF** action buttons.
3. **Period Summary Strip (Clean Table / Cards):**
   - Total Bookings (ride count) · Cash Rides & Revenue · Voucher Rides & Revenue · Expenses · Net (`SAR 0`, `SAR 1,500`, `Inter` + `tabular-nums`).
4. **Daily Bookings & Ride Payments Table (All Records):**
   - Flat corporate `Card` (`bg-surface border-line`) showing every ride for the selected month or custom range:
     - **Driver Page Columns:** `Date` | `Vehicle` | `Payment Method` | `Payment Status / Payer` | `Reference` | `Amount`
     - **Vehicle Page Columns:** `Date` | `Driver` | `Payment Method` | `Payment Status / Payer` | `Reference` | `Amount`
   - Bottom **Total** row showing total ride count and total `SAR` revenue, plus method filter pills (`All`, `Cash`, `Voucher`).

---

## 7-Day Execution Plan

### Day 1 — Database Custom-Range RPCs & Security Tests
- **Migration (`supabase/migrations/20261218000001_custom_range_reports.sql`):**
  - Add `public.get_driver_range_records(p_driver_id uuid, p_start date, p_end date)` (`SECURITY DEFINER`, guarded by `public.is_admin()`, validates `p_start <= p_end` and bounded range e.g. max 366 days):
    - Returns `summary` (`rides_count`, `cash_rides`, `voucher_rides`, `total_revenue`, `cash_revenue`, `voucher_revenue`, `expenses_total`, `expenses_paid_by_driver`, `handovers_confirmed`)
    - Returns `rides` (ordered `ride_date DESC, created_at DESC`, with `vehicle_plate`, `payment_method`, `payment_status`, `payer_name`, `reference`, `amount`)
    - Returns `expenses` for the same range.
  - Add `public.get_vehicle_range_records(p_vehicle_id uuid, p_start date, p_end date)` (`SECURITY DEFINER`, `is_admin()` guarded):
    - Returns `summary` (`rides_count`, `cash_rides`, `voucher_rides`, `total_revenue`, `cash_revenue`, `voucher_revenue`, `expenses_total`, `net_revenue`)
    - Returns `rides` (with `driver_name`, `driver_code`, `payment_method`, `payment_status`, `payer_name`, `reference`, `amount`)
    - Returns `expenses` for the same range.
- **Database Tests (`supabase/tests/database/custom_range_reports.test.sql`):**
  - Verify non-admin drivers receive `42501` (`Admin access required`).
  - Verify custom 10-day / mid-month / multi-month calendar ranges filter exact `ride_date` boundaries inclusively and exclude out-of-range rides.

### Day 2 — Shared UI Components (`DateRangePicker` & `DailyBookingsTable`)
- Create `src/components/admin/DateRangePicker.tsx`:
  - Presets (`This Month`, `Last Month`, `Last 7 Days`, `Custom`), `From` / `To` calendar pickers (`max={riyadhToday()}`), Navy active state, `h-5 w-5` calendar icons, zero animations.
- Create `src/components/admin/DailyBookingsTable.tsx`:
  - Shared sortable/filterable (`All` / `Cash` / `Voucher`) table component used by both Driver and Vehicle pages, with clean `SAR` formatting (`formatSar`), status badges (`Received` / `Collected` / `Outstanding`), total footer (`X rides · SAR Y`), and clean empty state.

### Day 3 — Shared Export / Save Helpers (CSV & Print/PDF)
- Extend `src/lib/data/reports.ts` & `src/lib/csv.ts` consumers with clean range-export helpers:
  - `driverRangeCsv(...)` & `vehicleRangeCsv(...)` (one-click `.csv` download with period metadata + all daily booking rows + totals).
  - Print-friendly view (`window.print()` / `@media print` clean layout) so clicking **Save PDF / Print** produces an executive single-range statement on both Driver and Vehicle pages.

### Day 4 — Simplify Driver Overview & Upgrade Driver Records (`/admin/drivers/[id]`)
- Update `src/components/admin/DriverOverview.tsx`:
  - **Remove** the `Last 12 months` yearly table and `This month, last month, year to date` comparison clutter.
  - Keep the clean 6 KPI summary cards + add the new **Daily Bookings & Ride Payments Table** for the active period/custom range right inside Driver Overview so admins see everything in one view without hunting across tabs.
- Wire `DateRangePicker` into `src/app/admin/drivers/[id]/page.tsx` (syncing `?from=...&to=...` in URL params cleanly so refreshes/bookmarks preserve the custom range, while keeping `Month` selection compatible for Settlement/Month-End tabs).

### Day 5 — Upgrade Vehicle Detail Page (`/admin/vehicles/[id]`)
- Transform `src/app/admin/vehicles/[id]/page.tsx` from an assignment-only page into a full **Vehicle Records Workspace**:
  - Header with vehicle info, **Driver Pay Setup** button, **Save CSV**, and **Print / Save PDF** buttons.
  - Shared `DateRangePicker` (`This Month`, `Last Month`, `Last 7 Days`, `Custom From–To`).
  - Clean Period Summary strip (`Bookings`, `Total Revenue`, `Cash vs Voucher`, `Vehicle Expenses`, `Net`).
  - Shared `DailyBookingsTable` showing all daily ride bookings and payment statuses with driver names and dates.
  - Keep `AssignmentHistory` cleanly below (or in a compact tab) alongside Vehicle Expenses.

### Day 6 — Navigation Polish (`Vehicles` List Link & Consistency Pass)
- In `src/app/admin/vehicles/page.tsx`: add a primary **"View Records"** button/link alongside **"Manage Setup"** so clicking any vehicle opens `/admin/vehicles/[id]` directly.
- Align spacing, `Inter` + `tabular-nums`, Navy/White/Gold styling, and `h-5 w-5` icons across Driver and Vehicle pages.

### Day 7 — End-to-End Testing & Verification
- **Database Tests (`npm run test:db`):** Confirm `custom_range_reports.test.sql` + all existing SQL tests pass.
- **Unit Tests (`npm test`):** Add Vitest tests for `driverRangeCsv` / `vehicleRangeCsv` totals and date-range preset calculations (`src/lib/dates.test.ts`).
- **Typecheck, Lint & Live Browser Verification:**
  - Verify `npx tsc --noEmit`, `npx eslint`, and `npm run build`.
  - Test live on `/admin/drivers/[id]` and `/admin/vehicles/[id]` with custom calendar ranges (e.g., `1 Aug – 30 Sept`), verify the yearly table is gone, daily ride payments render cleanly with totals, and CSV/Print save works cleanly.
