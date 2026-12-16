# Separate Voucher Printing & Admin Expense Entry Plan

**Goal:**
1. Let admins print/export **Voucher Statements separately** (per driver, per vehicle, or per payer across the fleet) with an official Navy corporate letterhead.
2. Let admins **add expenses directly** — clearly distinguishing **Paid by Driver** (reduces driver cash owed to company) vs **Paid by Office / Company** (e.g. `Terkhees`, `Mukhalfa`, repairs — affects vehicle/company costs without changing driver cash-in-hand).

---

## Phase 1 — Separate Voucher Printing & CSV Export

### 1.1 Dedicated Voucher Print Mode on Driver & Vehicle Pages
- **Targets:** `DailyBookingsTable.tsx`, `LedgerPrintHeader.tsx`, `src/app/admin/drivers/[id]/page.tsx`, `src/app/admin/vehicles/[id]/page.tsx`
- Add a **`Print Vouchers`** button right alongside `Print / PDF` and `Save CSV` in the Overview toolbar (automatically disabled when no voucher rides exist in the active custom date range).
- Add an optional **`Voucher CSV`** export (`driverVouchersCsv` / `vehicleVouchersCsv`) exporting only voucher rides with payer, reference, status, and totals.
- Clicking **`Print Vouchers`** switches into a voucher-only print layout before triggering `window.print()`, restoring normal view via `afterprint`:
  - **Letterhead:** `DRIVER VOUCHER STATEMENT` or `VEHICLE VOUCHER STATEMENT` with custom range (`From – To`) and Driver/Vehicle details.
  - **Summary Strip:** `Total Vouchers`, `Voucher Revenue`, `Collected`, `Outstanding`, plus per-payer subtotals (`Arif`, `Mehboob`, etc.).
  - **Table Columns:** `Sr.`, `Date`, `Payer`, `Reference / Route`, `Driver` *(on vehicle statement)*, `Amount`, `Status` (`Collected` / `Outstanding`).

### 1.2 Fleet-Wide Voucher Printing on `/admin/vouchers`
- **Targets:** `src/components/admin/screens/OutstandingScreen.tsx`, `src/app/api/admin/outstanding/route.ts`
- Add **Custom Date Range (`DateRangePicker`)**, **Payer Filter** (`All Payers` or a single payer like `Arif`), and **Status Filter** (`Outstanding`, `Collected`, `All`).
- Add **`Print Statement`** and **`Save CSV`** buttons so the admin can print a clean corporate statement to send directly to any voucher payer for collection.

---

## Phase 2 — Database & Storage Preparation for Admin Expenses

### 2.1 Verify Storage Upload & Audit Rules
- **Respect all standing project rules (`.agents/rules/AGENTS.md`):**
  - `expenses.receipt_image_url` stays **`NOT NULL`** and format-validated (`{uuid}/{YYYY-MM-DD}/{file}`) — every expense (driver or admin) must attach an uploaded receipt/invoice file.
  - Finalized vehicle payout months remain locked (`_assert_entry_month_open`) — blocked from adding back-dated vehicle expenses; admin must use corrections/adjustments for closed periods.
  - Every `INSERT` / `UPDATE` writes to `audit_log` automatically via existing triggers.
- Inspect `20260824000003_storage.sql` to ensure admins (`public.is_admin()`) are permitted to upload receipt files to the `receipts` bucket under `{driver_id}/{date}/{uuid}.{ext}`.

### 2.2 New Admin RPC `public.admin_add_expense(...)`
- **Migration:** `supabase/migrations/20261219000001_admin_add_expense.sql`
- Guarded with `PERFORM public._require_admin();` (`42501` if called by non-admin).
- Validates:
  - Positive `amount > 0`
  - `paid_by IN ('driver', 'company', 'office')`
  - `allocation IN ('Vehicle', 'Driver', 'Company')` (`vehicle_id` required when `allocation = 'Vehicle'`)
  - `payment_method IN ('Cash', 'Card', 'Transfer')`
  - Valid non-empty `receipt_image_url` matching `expenses_receipt_path_format`
  - Target vehicle's month is not finalized (`_assert_entry_month_open`)
- Inserts into `public.expenses`, lets existing triggers update `daily_summary` and `audit_log`, and returns the created record.
- Add pgTAP tests in `supabase/tests/database/admin_add_expense.test.sql` covering:
  - Admin adding a `paid_by = 'driver'` expense reduces `get_driver_live_balance.running_balance`
  - Admin adding a `paid_by = 'office'` vehicle expense reduces vehicle net without reducing driver's owed cash
  - Finalized month rejection and non-admin (`driver`) access rejection (`42501`).

---

## Phase 3 — Admin Expense Entry UI

### 3.1 Reusable `<AdminAddExpenseModal />` Component
- **File:** `src/components/admin/AdminAddExpenseModal.tsx`
- **Fields:**
  1. **Who Paid? (Clear 2-option selector + office/company detail):**
     - **Paid by Driver** (`paid_by = 'driver'`) — Deducted from the cash the driver owes the company.
     - **Paid by Office / Company** (`paid_by = 'office'` or `'company'`) — Logged on Vehicle/Company costs; does **not** reduce driver cash owed.
  2. **Charge To (`allocation`):** `Vehicle` (select vehicle — reduces vehicle net revenue), `Driver`, or `Company`.
  3. **Driver & Vehicle Selectors:** Pre-filled automatically when opened from a Driver page or Vehicle page.
  4. **Category Quick Chips:** `Fuel`, `Maintenance`, `Terkhees`, `Mukhalfa`, `Car Wash`, `Shahria`, `Other`.
  5. **Date, Amount (`SAR`), Payment Method (`Cash` / `Card` / `Transfer`), Description/Notes.**
  6. **Receipt / Invoice Upload (Required):** Uploads directly to Supabase Storage `receipts` bucket before calling `admin_add_expense`.

### 3.2 Entry Points in Admin Panel
- **Driver Profile (`/admin/drivers/[id]`):** **`+ Add Expense`** button in the Overview/Ledger toolbar — pre-selects that driver and their assigned vehicle, and immediately refreshes `All-Time Running Balance`, KPIs, and the Daily Ledger on save.
- **Vehicle Detail (`/admin/vehicles/[id]`):** **`+ Add Expense`** button in the toolbar — pre-selects that vehicle and its assigned driver, immediately refreshing vehicle summary and ledger on save.

---

## Phase 4 — Verification
- `npm run test:db` (verify new pgTAP assertions + full existing database suite).
- `npx eslint`, `npx tsc --noEmit`, `npm test`.
- Push `20261219000001_admin_add_expense.sql` to remote Supabase once approved.
