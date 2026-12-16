# Driver Detail & Profile UI/UX Cleanup Plan

**Goal:** Eliminate visual clutter, duplicate data, cramped wrapping, and competing date/export controls on `/admin/drivers/[id]` so the page feels simple, calm, and executive-grade.

---

## Problems Identified in Current Screen

1. **Duplicate Information:** Driver code, phone, vehicle (`Toyota Hiace · 9583 LRA`), commission (`35%`), and activity appear both in the 3-column header strip AND again in the `Profile` tab cards directly below.
2. **Too Many Header Controls:** Top-right shows `Statement`, `CSV`, and `December 2026` dropdown, while the `Overview` tab also shows `This Month / Last Month / Custom`, `Save CSV`, and `Print / PDF` — two competing period selectors on the same page.
3. **Too Many Overlapping Tabs (8 Tabs):** `Rides` and `Expenses` duplicate the unified ledger already in `Overview`, while `Reports` overlaps with `Statement` / `Settlements`.
4. **Cramped Card Headers & Wrapping:** Plate numbers (`9583 / LRA`) and card titles (`Assigned Vehicle & Pay / Terms`) wrap awkwardly across lines alongside crowded inline buttons.

---

## 4-Step Redesign Plan

### Step 1 — Minimalist Page Header (Remove the 3-Column Strip)
- **Top Header (2 clean lines):**
  - Left: `←` Back button, initials badge + **Driver Name** + **Status Badge** (`Active`), and one clean muted subtitle: `DRV-00001 · @khadim12 · Toyota Hiace (9583 LRA) · 35% Commission`.
  - Right: Keep **no global period dropdown** in the header (since `Overview` uses Custom Calendar Range and `Settlements` uses Monthly Periods). Only keep context-appropriate actions inside each active tab.
- **Result:** Reclaims ~150px of vertical screen space and removes all duplicate cards above the tabs.

### Step 2 — Reduce 8 Tabs to 5 Clear Tabs
| New Tab | Purpose | What It Replaces |
| :--- | :--- | :--- |
| **Overview** | Custom Calendar Range (`This Month`, `Last Month`, `Last 7 Days`, `Custom`), clean KPI cards, Daily Bookings & Expenses Ledger table (`All / Cash / Voucher / Expenses` filters), `Save CSV`, `Print / PDF`. | `Overview` + `Rides` + `Expenses` |
| **Cash & Vouchers** | Cash handovers and outstanding/collected voucher tracking for a selected month. | `Cash & vouchers` |
| **Settlements & Statements** | Month picker (`December 2026`), payout & balance breakdown, plus official monthly PDF/Excel/CSV statement export. | `Settlements & pay` + `Reports` + Header `Statement`/`CSV`/`Month` |
| **Profile** | Single organized home for Personal Details (Name, Code, Username, Phone, Status, Created, Last Activity), Assigned Vehicle & Pay Terms, Edit Details, and Employment/Offboarding (`Joined Date`, `Start Leaving`). | Header strip + Profile tab |
| **History** | Chronological assignment, pay term, and status history. | `History` |

### Step 3 — Clean 2-Card Layout for the `Profile` Tab
- **Strict single-line card headers:** Short titles (`Driver Details`, `Vehicle & Pay`) with a single clean button (`Edit`, `Setup`) so headers never wrap onto two lines.
- **No wrapping on codes or plates (`whitespace-nowrap`):** Plates (`9583 LRA`), codes (`DRV-00001`), and dates stay crisp on single lines.
- **Consistent key–value grid:** `11px` uppercase muted labels over `14px` semibold values, uniform `p-5` padding, and `1px solid` borders (`#E2E8F0`).
- **Discreet Employment & Offboarding footer:** Clean bordered row for tenure/joining date edit and offboarding actions (`Start leaving…`) away from the page title.

### Step 4 — Verification
- Check desktop (`1280px+`) and mobile (`390px`) layouts in both `Overview` and `Profile` tabs for zero horizontal overflow, zero duplicate labels, and crisp alignment.
- Run `npx eslint`, `npx tsc --noEmit`, and `npm test` after applying changes.
