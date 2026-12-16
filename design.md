# Design System — Driver Finance (Corporate UI)

**Scope:** Admin Web Portal (`/admin`) and Driver Mobile PWA (`/driver`) — Partner portal removed.  
**Style:** Simple, high-contrast corporate finance UI. Crisp white surfaces with deep **Navy Blue** structure, a **Dark Yellow / Gold** executive accent touch, tabular numerals, and clean semantic status colors.

---

## 1. Color Scheme

Use CSS variables defined in [globals.css](src/app/globals.css) — avoid ad-hoc `indigo-*`, neon gradients, or pastel card backgrounds.

| Token | Light | Dark | Usage |
|---|---|---|---|
| `--color-canvas` / `--background` | `#F8FAFC` | `#090D16` | Page background (clean cool-white / deep navy-slate) |
| `--color-surface` / `--card` | `#FFFFFF` | `#111827` | Cards, panels, tables, sidebar, modals |
| `--color-line` / `--border` | `#E2E8F0` | `#1E293B` | 1px dividers, card & input borders |
| `--color-navy` / `--primary` | `#0F294A` | `#1E3A5F` | Primary corporate color (sidebar active, primary buttons, brand headers) |
| `--color-navy-deep` | `#0A1D36` | `#060B14` | Login brand panel, dark header bars |
| `--color-ink` / `--foreground` | `#0F172A` | `#F8FAFC` | Primary headings, body text, key figures |
| `--color-ink-soft` / `--muted-foreground` | `#475569` | `#94A3B8` | Labels, subtitles, table headers |
| `--color-gold` / `--accent-gold` | `#B45309` / `#CA8A04` | `#EAB308` | Dark yellow corporate accent touch (active highlights, badges, key callouts) |
| `--color-success` | `#15803D` | `#22C55E` | Positive revenue, synced, finalized, collected |
| `--color-warning` | `#B45309` | `#F59E0B` | Pending review, drafts, outstanding vouchers, expiry warnings |
| `--color-danger` / `--destructive` | `#B91C1C` | `#EF4444` | Expenses, disputed items, validation/sync errors, destructive actions |

**Theme Balance:**
- **80% White & Slate Neutrals** (`#FFFFFF`, `#F8FAFC`, `#E2E8F0`) for clean readability.
- **15% Navy Blue** (`#0F294A`) for navigation anchors, primary buttons, and headings.
- **5% Dark Yellow + Semantic Colors** (`#CA8A04` / `#B45309` gold accent, `#15803D` success, `#B91C1C` danger) for status and attention cues only.

---

## 2. Typography & Formatting

Loaded in [layout.tsx](src/app/layout.tsx):

| Role | Font | Tailwind Class | Usage |
|---|---|---|---|
| Headings & Titles | **Inter** | `font-sans font-bold tracking-tight` | Page titles (`text-2xl font-bold`), card titles, KPI hero numbers |
| Body & Controls | **Inter** | `font-sans` | Labels, table cells, navigation, body copy (`text-sm`) |
| Numbers, Codes & Dates | **Inter** (`tabular-nums`) | `tabular-nums` | Money amounts, `DRV-00000`, plate numbers, timestamps (vertically aligned digits in the same corporate font) |

**Formatting Standards:**
- **Currency:** Always `SAR <amount>` (`SAR 0`, `SAR 1,234`; omit `.00` on whole numbers and keep 2 decimals only when fractional, e.g. `SAR 1,234.50`). Negative balances use `−SAR 1,234`.
- **Dates:** Asia/Riyadh timezone (`16 Dec 2026` in UI, `YYYY-MM-DD` in exports/inputs).

---

## 3. Layout, Spacing & Elevation

- **Admin Shell (`/admin`):** Fixed left sidebar (`w-64`, `bg-surface`, `border-r border-line`) on desktop with navy active indicator (`bg-navy/5 text-navy border-l-2 border-gold`), collapsible header menu on mobile. Content container `max-w-7xl mx-auto p-4 md:p-6 space-y-6`.
- **Driver Shell (`/driver`):** Single-column mobile-first (`max-w-md mx-auto`), top sync status strip (`SyncStatusBanner`), fixed bottom navigation (`h-16`) with 4 items (`My Day`, `History`, `Summary`, `Profile`) using Navy active icon/text.
- **Border Radius:** `rounded-lg` (`8px`) for buttons, inputs, tabs; `rounded-xl` (`12px`) for cards, modals, alerts; `rounded-full` for badges.
- **Elevation:** Flat `border border-line` by default; `shadow-sm` for interactive cards/dropdowns; `shadow-lg` only for dialogs/drawers.

---

## 4. Navigation Structure (Admin + Driver Only)

### Admin Sidebar (8 items, grouped)
- **Main:** `Overview` (`/admin`), `Inbox` (`/admin/inbox` — badge for pending handovers + unreviewed expenses + corrections)
- **Manage:** `Drivers` (`/admin/drivers`), `Vehicles` (`/admin/vehicles`)
- **Finance:** `Month End` (`/admin/month-end` — tabs: `Checklist` · `Payouts` · `Driver settlements`), `Vouchers` (`/admin/vouchers` — outstanding vouchers + count badge)
- **Reports & System:** `Reports` (`/admin/reports` — tabs: `Monthly reports` · `Daily entries`), `Audit Log` (`/admin/audit`)

*(Removed: `/partner`, `Partners` nav item, `Partner settlements` tab, `Handed to partners` voucher tab, and `PortalSwitch`.)*

### Login Screen (`/login`)
- Two-tab role switch only: **Admin** (email + password) and **Driver** (username + password).

---

## 5. Core UI Components & Widgets

### Buttons (`src/components/ui/button.tsx`)
| Variant | Style | Use Case |
|---|---|---|
| **Primary (`default`)** | `bg-navy text-white hover:bg-navy/90` | Save, Submit, Finalize, Sign In, `Add Ride` |
| **Gold Accent (`accent`)** | `bg-gold text-white hover:bg-gold/90` | Highlighted corporate CTAs (e.g., `Close Month`, `Run Payroll`) |
| **Outline (`outline`)** | `border border-line bg-surface text-ink hover:bg-canvas` | Secondary actions, Export CSV/PDF, Cancel |
| **Ghost (`ghost`)** | `text-ink-soft hover:bg-canvas hover:text-ink` | Toolbar icons, back arrows, row actions |
| **Destructive** | `bg-danger/10 text-danger border border-danger/20 hover:bg-danger/20` | Reject, Dispute, Sign Out |

- **Sizes:** `h-9 px-4 text-sm` on Admin desktop; `h-11 px-4 text-sm font-semibold` (44px+ touch target) on Driver mobile.

### KPI Cards & Summary Widgets
- **Grid:** `grid-cols-2 lg:grid-cols-4 gap-4`.
- **Anatomy:** Flat `Card` (`bg-surface border-line rounded-xl p-4`), subtle top/left navy or gold rule on primary KPIs, small muted label (`text-xs font-medium text-ink-soft`) + Lucide icon (`h-5 w-5`), bold figure (`text-2xl font-bold tabular-nums`), and 1-line comparison or caption (`text-xs text-ink-soft`).
- **Rule:** Never show `SAR 0.00` when a query fails—render an inline danger alert banner with a `Retry` button.

### Forms, Inputs & Selectors (`input.tsx`, `select.tsx`, `switch.tsx`)
- `h-9` (Admin) / `h-11` (Driver) with `border-line bg-surface rounded-lg`, `focus-visible:ring-2 focus-visible:ring-navy/25 focus-visible:border-navy`.
- Currency inputs: `tabular-nums`, spin buttons hidden globally.
- Mandatory receipt upload (Driver Expense): dashed drop/camera zone showing compressed preview thumbnail; tapping Review without a receipt displays a Danger alert banner.

### Tabs (`TabHub` & `tabs.tsx`)
- URL-synced query parameter (`?tab=...&month=...`) so browser Back/Forward and deep links work.
- Segmented bar (`bg-canvas p-1 rounded-lg border border-line`) with active Navy pill (`bg-navy text-white font-semibold`).

### Data Tables & Lists
- Container: `rounded-xl border border-line bg-surface overflow-x-auto`.
- Header: `bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-soft`.
- Numeric columns right-aligned (`text-right tabular-nums`); text columns left-aligned.
- Always include `SkeletonCard` during initial/period loads and `EmptyState` when zero rows match.

### Status Badges (Inline Pills)
| State | Style |
|---|---|
| `Active` / `Finalized` / `Collected` / `Synced` | `bg-success/10 text-success border border-success/20` |
| `Leaving` / `Draft` / `Outstanding` / `Pending` / `Warning` | `bg-warning/10 text-warning border border-warning/25` |
| `Attention` / `Count Pill` (Inbox, Vouchers) | `bg-gold/15 text-gold border border-gold/30` |
| `Left` / `Disputed` / `Failed` | `bg-danger/10 text-danger border border-danger/20` |
| `Inactive` / `Closed` / `Locked` | `bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400` |

### Charts (`recharts`)
- Max 2 bars (`Revenue` `#0F294A` Navy, `Expenses` `#B91C1C` Crimson) + optional `Net` line (`#CA8A04` Dark Yellow/Gold).
- Crisp `#E2E8F0` dashed horizontal gridlines, `SAR` Y-axis formatter (no rounding small values to `0k`), floating `bg-surface border-line` tooltip.

### Icons (`lucide-react`) & iOS Large App Icons
- **Library:** `lucide-react` exclusively (configured in `components.json`), clean rounded stroke (`strokeWidth={1.75}`), iOS SF-Symbol proportions; zero emojis or mixed icon packs.
- **UI Sizes (Large iOS-style clarity):**
  - `size-5` (`20px`) — Admin sidebar nav, buttons, inputs, KPI headers, table actions.
  - `size-6` (`24px`) — Driver mobile bottom tab bar (`h-16`, `44px+` touch targets), Driver quick-action buttons, page headers, alert banners.
  - `size-7` (`28px`) — Empty states and error-boundary hero circles (`size-14` tinted container).
- **Icon Colors:**
  - Default / inactive: `text-ink-soft` (`#475569`)
  - Active nav / primary: `text-navy` (`#0F294A`)
  - Corporate accent / highlights: `text-gold` (`#CA8A04`)
  - Status: `text-success` (`#15803D`), `text-warning` (`#B45309`), `text-danger` (`#B91C1C`)
- **iOS & PWA App Icons (`public/manifest.json`, `src/app/layout.tsx`, `public/icon-*.png`):**
  - Set `theme_color`, `background_color`, and `msapplication-TileColor` to Navy (`#0F294A`).
  - **Full-bleed iOS large icon artwork** (`apple-touch-icon.png` `180x180`, `src/app/apple-icon.png`, `src/app/icon.png`, `icon-192x192.png`, `icon-512x512.png`, plus `72`–`384` sizes): **Navy (`#0F294A`)** edge-to-edge background (no transparent inner frame, so iOS Home Screen squircle mask renders it full-size) with a bold **White (`#FFFFFF`)** symbol and **Dark Yellow (`#CA8A04`)** accent line.

### Modals, Drawers & Error States
- **Admin Desktop:** Centered `Dialog` (`max-w-lg rounded-xl border-line bg-surface`).
- **Driver Mobile:** Bottom `Drawer` with swipe handle for pickers/confirmations.
- **Error Boundaries (`error.tsx`):** Concise message (`Something went wrong. Your data is safe.`) + Navy `Try again` button.

### Print / PDF Reports
- `print:bg-white print:text-black`, `print:hidden` on sidebars/bottom nav/action buttons, clean bordered tables for `VehicleMonthReportView` and `DriverStatementView`.

---

## 6. UI Rules & Anti-Patterns

- **No Animations (Except Data Loading):** Do not use entrance, hover-transform, scale, bounce, slide, or pulse animations (`animate-in`, `fade-in`, `slide-in-*`, `active:scale-*`, `hover:translate-y-*`, `animate-pulse` on live badges). State changes and navigation must be crisp and instant. **Only** data-loading screens (`SkeletonCard` placeholders and `Loader2` `animate-spin` during async fetches/sync) may animate.
- Use **Lucide icons** (`lucide-react`) consistently—never use emojis as UI icons.
- Maintain WCAG AA contrast (`>= 4.5:1`) in both light and dark modes.
- Do not leave any Partner UI copy (`Partner Equity Split`, `My Share`, `Handed to partners`, `is_partner` badges) anywhere in Admin or Driver screens.
