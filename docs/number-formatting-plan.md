# Clean Number & Currency Formatting Plan (`0` instead of `0.00`)

> **Goal:** Replace all trailing `.00` / fixed two-decimal currency formatting (`0.00`, `500.00`, `1,000.00`) across the **Admin Panel**, **Driver App**, **Reports**, and **Alert Messages** with one shared formatter so whole numbers always render cleanly (`0`, `500`, `1,000`), while keeping exact decimals only when a fractional amount genuinely exists (e.g. `33.33` or `12.50`).

---

## 1. Formatting Standard (`src/lib/format.ts`)

Currently the codebase duplicates inline `fmt()`, `money()`, `.toFixed(2)`, and `.toLocaleString()` helpers across 25+ files, mixing `SAR 0.00`, `SAR 0`, and `0.00 SAR`.

Create one shared module `src/lib/format.ts` with unit tests (`src/lib/format.test.ts`):

| Helper | Behavior | Examples |
|---|---|---|
| `formatAmount(n)` | Rounds to 2 decimals (`Math.round(n * 100) / 100`). Shows `0` decimals when whole; up to `2` decimals when fractional (`en-SA` grouping). Treats `-0` as `0`. | `0` → `0`<br>`500` → `500`<br>`1000` → `1,000`<br>`1250.5` → `1,250.50`<br>`-42.75` → `−42.75` |
| `formatSar(n)` | Prefixes `SAR ` consistently everywhere (replaces trailing `SAR` suffixes too). | `0` → `SAR 0`<br>`1500` → `SAR 1,500`<br>`-200` → `−SAR 200` |
| `formatSignedSar(n)` | Explicit `+` / `−` sign for settlement lines and balances. | `+1000` → `+SAR 1,000`<br>`-500` → `−SAR 500`<br>`0` → `SAR 0` |
| `formatPercent(n)` | Whole percentages without `.0` (`35%`), fractional kept (`32.5%`). | `35` → `35%`<br>`32.5` → `32.5%` |

> **Note on decimal policy:** Rounding whole numbers hides `.00`, while real halala fractions (e.g. from pro-rated salaries or commission splits) display cleanly to 2 decimals (`1,250.50`) via `minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2, maximumFractionDigits: 2`.

---

## 2. Exact Files to Update Across the Codebase

### Phase 1 — Shared Utility & Tests
- Add `src/lib/format.ts` and `src/lib/format.test.ts` (cover `0`, `-0`, positive/negative whole numbers, 1-decimal and 2-decimal numbers, `NaN`/`null`/`undefined`).

### Phase 2 — Admin Panel (`src/app/admin/` & `src/components/admin/`)
Replace every inline `fmt` / `money` / `.toFixed(2)` with `formatAmount` / `formatSar`:
- `src/app/admin/page.tsx` (`fmt`) & `src/app/admin/revenue-chart.tsx` (Tooltip formatter)
- `src/lib/realtime/use-realtime-admin.ts` (`fmtMoney` for notification bell amounts)
- `src/components/admin/DriverOverview.tsx` (`money`, percentage formatting)
- `src/components/admin/DriverCashVouchers.tsx` (`money`)
- `src/components/admin/DriverReportsTab.tsx` (`money`)
- `src/components/admin/DriverClearance.tsx` (written-off & voucher outstanding notices)
- `src/components/admin/screens/CorrectionsScreen.tsx` (`fmt`)
- `src/components/admin/screens/DailyEntriesScreen.tsx` (`trx.amount.toLocaleString()`)
- `src/components/admin/screens/DriverSettlementsScreen.tsx` (balance summaries, notices, input pre-fill without forced `.00` when whole)
- `src/components/admin/screens/ExpenseReviewScreen.tsx` (`fmt`)
- `src/components/admin/screens/HandoversScreen.tsx` (`fmt`)
- `src/components/admin/screens/MonthCloseScreen.tsx` (`fmt`)
- `src/components/admin/screens/OutstandingScreen.tsx` (KPIs and table amounts)
- `src/components/admin/screens/SalaryRunsScreen.tsx` (`fmt`)
- `src/components/SettlementBreakdown.tsx` (`fmt`, `signed`)

### Phase 3 — Driver App (`src/app/driver/` & `src/components/driver/`)
Unify every screen onto `formatAmount` / `formatSar` and normalize `SAR <amount>` prefix placement:
- `src/app/driver/page.tsx` (Expected Cash hero + KPI cards)
- `src/app/driver/add-expense/page.tsx` (balance hints, summary total, `Cash Impact`, replace `'SAR 0.00'` with `'SAR 0'`)
- `src/app/driver/expenses/page.tsx` (summary cards, expense rows, modal total, `'SAR 0'`)
- `src/app/driver/history/page.tsx` (day totals and ride/expense rows — switch `amount.toFixed(2) SAR` to `SAR ${formatAmount(amount)}`)
- `src/app/driver/cash/page.tsx` (balance card, breakdown, ledger `+ SAR` / running balance)
- `src/app/driver/cash/reconciliation/page.tsx` (expected cash & variance display)
- `src/app/driver/vouchers/page.tsx` (summary cards, payer group totals, ride amounts)
- `src/app/driver/summary/page.tsx` (`fmt`)
- `src/app/driver/revenue-share/page.tsx` (`fmt`)
- `src/app/driver/profile/page.tsx` (`fixedSalary`)
- `src/components/driver/CorrectionRequestModal.tsx` (`recordAmount`)

### Phase 4 — Reports, Exports, SQL Alerts & Design Spec
- `src/components/reports/ReportTable.tsx` (`money`)
- `src/lib/reports/exportDriverReport.ts` (`money` for PDF/Excel exports)
- `src/lib/reports/driverMonthReport.test.ts` (update any `.00` expectations if report strings use `formatAmount`)
- `src/app/api/admin/export-salary/route.ts` (format `companyNet` without forced `.00` when whole, or keep raw numeric string)
- `supabase/migrations/20261217000001_driver_compliance_alerts.sql` (update `to_char(..., 'FM999,999,990.##')` via a small SQL migration or `CREATE OR REPLACE FUNCTION` so alert text like `SAR 85.00` becomes `SAR 85`)
- `design.md` (§2 Formatting Standards: update `SAR 1,234.00` example to `SAR 1,234`, decimals only when fractional).

---

## 3. Execution Order & Verification

1. **Build & test `src/lib/format.ts`** (`vitest` verifies `0`, whole integers, negatives, and decimals).
2. **Migrate Admin + Reports** in one pass, replacing all local `fmt`/`money` duplicates.
3. **Migrate Driver App** in one pass, checking offline Dexie views (`/driver`, `/driver/history`, `/driver/expenses`, `/driver/cash`, `/driver/vouchers`).
4. **Update SQL alert formatting & `design.md`**.
5. **Run Full Verification:**
   - `Select-String` scan in `src/` for leftover `.toFixed(2)` or `minimumFractionDigits: 2`
   - `npx tsc --noEmit`
   - `npm test` (including new `format.test.ts` and updated report tests)
   - `npm run test:db`
   - Visual spot-check on `/admin`, `/admin/drivers/[id]` (Last 12 months table), and `/driver`.
