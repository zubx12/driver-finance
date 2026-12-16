# Driver Compliance & Reminder Alerts Plan

> **Scope:** Automated **Reminder (`Warning`)** and **Danger (`Critical`)** alerts for **Active** drivers missing rides for 3+ days and expense receipt compliance — displayed cleanly in the **Admin Notification Bell + Alert Strip** and the **Driver App**, while strictly hiding **Inactive** and **Left/Removed** drivers.

---

## 1. Core Rules & Filtering (No Inactive / Removed Drivers)

Every alert query and UI surface must enforce this strict eligibility filter at the database level:

- **Included drivers:** `drivers.status = 'Active'` **AND** open employment (`driver_employment_periods` with `last_working_day IS NULL AND left_on IS NULL`).
- **Excluded drivers (never shown):** `Inactive`, `Suspended`, `Left`, or drivers currently in leaving/clearance notice (`last_working_day IS NOT NULL`).
- **New-driver grace window:** Drivers whose `joined_on` (or `created_at::date`) is fewer than 3 days ago (`joined_on > app_today() - 3`) are excluded from the "3 days missing rides" alert so newly onboarded drivers are not falsely flagged.

---

## 2. Alert Types & Severity Tiers

Aligns with `design.md` semantic colors (`Warning / Reminder` = Dark Yellow/Amber `#B45309`, `Danger` = Crimson `#B91C1C`):

| Alert Code | Trigger Condition (Active Drivers Only) | Severity | Recommended Action |
|---|---|---|---|
| `NO_RIDES_3D` | `last_ride_date <= app_today() - 3` (or `NULL` when `joined_on <= app_today() - 3`) for 3–4 days | **Reminder** (`Warning`) | Admin calls/reminds driver; Driver sees reminder banner on `/driver` |
| `NO_RIDES_5D` | `5+` days since last ride (approaching the 7-day DB entry cutoff in `_check_entry_rules`) | **Danger** (`Critical`) | Urgent follow-up before entries require manual correction requests |
| `MISSING_RECEIPT` | Any expense row for an active driver where `nullif(trim(receipt_image_url), '') IS NULL`, `receipt_image_url LIKE 'offline://%'`, or file is missing in `storage.objects` (`bucket_id = 'receipts'`) | **Danger** (`Critical`) | Flagged in Admin Bell & Expense Review; blocked in Driver sync/form |
| `PENDING_EXPENSE_REVIEW` | Unreviewed company/driver expense (`review_status = 'unreviewed'`) older than 3 days | **Reminder** (`Warning`) | Links to `/admin/inbox?tab=expenses` |
| `MISSING_PAY_TERMS` | Active driver assigned to a vehicle (`vehicle_id IS NOT NULL`) with no active row in `driver_compensation` | **Reminder** (`Warning`) | Links to `/admin/vehicles/[id]/setup` |

---

## 3. Architecture & Changes by Layer

### Step 1 — Database Enforcement & Alerts RPC (`supabase/migrations/`)
1. **Tighten Expense Receipt Constraint (DB Guard):**
   - Keep `expenses.receipt_image_url NOT NULL` and add `CHECK (nullif(trim(receipt_image_url), '') IS NOT NULL AND receipt_image_url NOT LIKE 'offline://%')` (verified against existing rows with `NOT VALID` + cleanup or full validation).
   - Keep `_check_entry_rules()` trigger verifying `storage.objects` for driver inserts/updates (`bucket_id = 'receipts'`).
2. **Create `public.get_admin_compliance_alerts()` RPC (`SECURITY DEFINER`, `is_admin()` guarded):**
   - Single database query scanning only `status = 'Active'` drivers + active `driver_employment_periods`:
     - Computes `last_ride_date` per active driver from `daily_summary` (avoiding raw full-table scans on `rides`, per `AGENTS.md`).
     - Flags `NO_RIDES_3D` (`3–4` days) and `NO_RIDES_5D` (`>= 5` days).
     - Checks active drivers' `expenses` for missing/broken `storage.objects` receipts (`MISSING_RECEIPT`).
     - Returns `{ id, code, severity ('warning' | 'danger'), driver_id, driver_name, vehicle_plate, days_missing, last_ride_date, title, detail, href, created_at }` ordered by severity (`danger` first), then `days_missing DESC`.
3. **Create `public.get_driver_reminders()` RPC (`driver`-scoped via `my_driver_id()`):**
   - Returns only the signed-in active driver's own reminders (e.g. days since last logged ride when `>= 3` days, or any failed/missing receipt item), returning empty for non-active drivers.

### Step 2 — Admin Notification Bell & Overview Alert Strip
1. **Integrate into `AdminNotificationBell` (`src/app/admin/AdminNotificationBell.tsx`):**
   - Add an **Alerts / Reminders** filter tab alongside `All`, `Rides`, `Expenses`, `Handovers`, `Corrections`.
   - Badge count highlights active `Danger` / `Reminder` compliance alerts cleanly (Dark Yellow for reminders, Crimson badge indicator if any `danger` alert exists).
   - Clicking an alert opens the driver's page (`/admin/drivers/[id]`) or Inbox (`/admin/inbox?tab=expenses`).
2. **Compact Overview Strip (`src/app/admin/page.tsx`):**
   - Optionally show a slim, dismissible **Compliance Strip** above KPI cards *only when* `danger` or `3+ day missing ride` alerts exist (e.g., `"2 active drivers have no rides in 3+ days · View Alerts"`), never showing historical activity logs or inactive/left drivers.
3. **Drivers Table Indicator (`src/app/admin/drivers/page.tsx`):**
   - Under **Active** filter only, display a subtle `"3d no rides"` (Dark Yellow) or `"5d+ no rides"` (Crimson) pill on affected drivers. Under **Inactive** / **Left**, suppress all missing-ride warnings completely.

### Step 3 — Driver App Safeguards & In-App Reminders
1. **My Day Reminder (`src/app/driver/page.tsx`):**
   - If the active driver has `>= 3` days with zero local (Dexie) and zero server rides:
     - **3–4 days (`Warning` / Dark Yellow banner):** *"Reminder: You haven't logged rides in X days. Add today's rides now."* with direct **Add Ride** CTA.
     - **5–7 days (`Danger` / Crimson banner):** *"Urgent: X days without rides logged. Entries older than 7 days lock automatically and require office correction."*
2. **Add Expense Receipt Guard (`src/app/driver/add-expense/page.tsx` & `src/lib/data/syncQueue.ts`):**
   - Show an explicit **Danger alert box** if the driver attempts to submit without a receipt photo (`"Receipt photo is required — expenses without a receipt cannot be saved or synced"`).
   - Inspect local Dexie `expenses` queue for any `failed` or missing-blob items and surface a clear **Retry / Re-attach Receipt Photo** banner so no expense is silently stranded offline.

---

## 4. Rollout & Verification Plan

| Day | Deliverable | Verification |
|---|---|---|
| **Day 1** | DB migration (`get_admin_compliance_alerts`, `get_driver_reminders`, receipt `CHECK`) + pgTAP/SQL tests | `npm run test:db` proves: (1) Active driver silent 3d → `warning`, 5d → `danger`; (2) `Inactive` & `Left` drivers → **0 rows returned**; (3) Newly joined `< 3d` driver → **0 rows**; (4) Missing/empty receipt rejected by DB; (5) Driver A cannot call `get_admin_compliance_alerts()` or read Driver B's reminders |
| **Day 2** | Wire `AdminNotificationBell` Alerts tab + `use-realtime-admin.ts` + Drivers list pill | TypeScript + Vitest + live browser verification with 1 Active silent driver vs 1 Inactive driver |
| **Day 3** | Driver `/driver` 3-day/5-day banner + `/driver/add-expense` Danger receipt validation + offline queue test | Airplane-mode test: log expense with receipt offline, reconnect, verify sync; attempt submit without photo → clear Danger prompt |
