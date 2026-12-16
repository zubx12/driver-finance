# Password Reset Plan — Admin & Driver Portals

> **Scope:** Production design for forgotten-password recovery and in-app password changes across the **Admin** (`/login`) and **Driver** (`/login/driver`) portals, aligned with `AGENTS.md`, `design.md`, and `docs/admin-navigation-plan.md`.

---

## 1. Architecture Context

Admin and Driver accounts use different authentication patterns and therefore require distinct reset flows:

| Role | Sign-In Identifier | Real Inbox? | Reset Mechanism |
|---|---|---|---|
| **Admin** | Email (`admin@zubi.com`, etc.) | Yes | Self-service Supabase Auth email recovery link |
| **Driver** | Username (`<username>@driverfinance.internal`) | **No** (synthetic domain) | Driver submits reset request to office → Admin issues one-time temporary password (plus optional forced change on next login) |

**Security constraints (`AGENTS.md`):**
- Drivers have no self-registration and no external email; resets must remain admin-governed.
- Never confirm whether an email or username exists in public responses (anti-enumeration).
- Never store plaintext passwords in `audit_log` or application tables.
- Preserving offline Dexie queue items (`syncStatus !== 'synced'`) is mandatory if a driver logs back in after a reset on the same phone.

---

## 2. Track A — Admin Forgot Password (Email Recovery)

### User Flow
1. On `/login`, admin clicks **Forgot password?** beneath the password input → navigates to `/login/forgot-password`.
2. Admin enters their email address and submits.
3. Server route `POST /api/auth/admin-forgot-password`:
   - Validates email format with Zod.
   - **Rejects/ignores `@driverfinance.internal`** addresses (drivers must use `/login/driver/forgot`).
   - Calls `supabase.auth.resetPasswordForEmail(email, { redirectTo: '${origin}/login/reset-password' })`.
   - Always returns `200 OK` with a generic message: *"If an admin account exists for that email, a reset link has been sent."*
4. Admin clicks the email recovery link → lands on `/login/reset-password`:
   - Exchanges the PKCE `code` (or `token_hash` + `type=recovery`) for a temporary session.
   - Displays **New Password** + **Confirm Password** (`>= 8` characters, at least 1 digit).
   - Calls `supabase.auth.updateUser({ password })`, verifies role via `homePath(user)`, and redirects to `/admin`.

### Middleware & Supabase Config
- `src/lib/supabase/middleware.ts`: ensure `/login/forgot-password` and `/login/reset-password` stay under `pathname.startsWith('/login')` (`isAuthRoute`), and do **not** auto-redirect an active recovery session away from `/login/reset-password` before the password update completes.
- **Supabase Dashboard → Authentication → URL Configuration:** add `http://localhost:3000/login/reset-password`, LAN dev URL if used, and production `https://<domain>/login/reset-password` to **Redirect URLs**.

---

## 3. Track B — Driver Forgot Password (Office Request + Admin Reset)

### Phase 1: Database Migration (`20261217000001_password_reset_requests.sql`)
- Create `public.password_reset_requests`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE`
  - `requested_username text NOT NULL`
  - `driver_note text` (optional phone/contact note)
  - `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed'))`
  - `resolved_by uuid`
  - `resolved_at timestamptz`
  - `created_at timestamptz NOT NULL DEFAULT now()`
- **Row-Level Security (`AGENTS.md` #1):**
  - Enable RLS on `public.password_reset_requests`.
  - Add `admin_all` policy (`public.is_admin()`) for SELECT/UPDATE.
  - Grant **no** `anon` or `driver` policies (public submissions go strictly through a rate-limited server API route using `service_role`).
- Update `get_admin_nav_counts()` so `pending` reset requests are included in the **Inbox** count badge (`inbox`) and exposed as `password_resets` (following `docs/admin-navigation-plan.md`: add as a new tab in **Inbox**, not a new sidebar item).

### Phase 2: Driver Request UI (`/login/driver/forgot`)
- On `/login/driver`, add **Forgot password?** link → `/login/driver/forgot` (built with `LoginShell`).
- Driver enters **Username** and optional **Phone / Note**.
- `POST /api/auth/driver-reset-request`:
  - Rate-limited (e.g., max 3 requests per 15 min per normalized username / IP).
  - Looks up active `drivers` row by normalized `username` (`status = 'Active'` and `linked_auth_id IS NOT NULL`).
  - If found and no `pending` request exists in the last 15 minutes, inserts a `pending` row into `password_reset_requests`.
  - **Always returns generic `200 OK`:** *"Your request has been sent to the office. Your administrator will share a new temporary password with you."* (plus office contact guidance for urgent road lockouts).

### Phase 3: Admin Reset Action (`POST /api/admin/reset-driver-password`)
- Accessible from two places in Admin (no extra nav clutter):
  1. **Admin → Inbox → Password Resets** tab (`src/app/admin/inbox/page.tsx`) — resolves pending driver requests in 1 click.
  2. **Admin → Drivers → `[id]`** (`DriverProfile`) — proactive reset even if a driver called on the phone instead of submitting online.
- API behavior (`POST /api/admin/reset-driver-password`):
  - Verifies `getAppRole(user) === 'admin'`.
  - Validates `{ driverId, newPassword? }` with Zod (`>= 8` chars, `>= 1` digit; or auto-generates a strong 10-char temporary password if omitted).
  - Verifies target `drivers.linked_auth_id` exists and ensures target Auth user does **not** hold `app_metadata.role === 'admin'` (returns `403` if admin).
  - Calls `adminClient.auth.admin.updateUserById(linked_auth_id, { password, user_metadata: { ...existing, must_change_password: true } })`.
  - Marks open `password_reset_requests` for `driver_id` as `resolved` (`resolved_by = user.id`, `resolved_at = now()`).
  - Inserts an `audit_log` entry (`table_name = 'drivers'`, `action = 'PASSWORD_RESET'`, metadata `{ driver_id, driver_name, reset_by }` — never storing the password).
  - Returns the temporary password **once** to the Admin UI with a one-click Copy button.

---

## 4. Track C — Signed-In Change Password & First-Login Update

- **Driver Profile (`/driver/profile`) & Admin Settings:**
  - Add a **Change Password** modal/section requiring **Current Password** + **New Password** (`>= 8` chars, `>= 1` digit) + **Confirm Password**.
  - Verifies current password before calling `supabase.auth.updateUser({ password, data: { must_change_password: false } })`.
- **Temporary Password Prompt (`must_change_password`):**
  - When a driver signs in after an Admin reset (`user.user_metadata.must_change_password === true`), display a non-dismissible prompt on `/driver` asking them to choose their own personal password before continuing (offline Dexie queue remains untouched).

---

## 5. Step-by-Step Implementation Order

| Step | Work | Key Files |
|---|---|---|
| **1. DB & RLS** | Add `password_reset_requests`, RLS, `get_admin_nav_counts` update, and DB RLS tests | `supabase/migrations/20261217000001_password_reset_requests.sql`, `supabase/tests/database/password_reset_requests.test.sql` |
| **2. Middleware & Callback** | Allow recovery flow on `/login/reset-password` without premature redirect to `/admin` | `src/lib/supabase/middleware.ts` |
| **3. Admin Recovery UI & API** | Add `/login/forgot-password` and `/login/reset-password` using `LoginShell` | `src/app/(auth)/login/forgot-password/page.tsx`, `src/app/(auth)/login/reset-password/page.tsx`, `src/app/api/auth/admin-forgot-password/route.ts` |
| **4. Driver Request UI & API** | Add `/login/driver/forgot` and rate-limited `driver-reset-request` route | `src/app/(auth)/login/driver/forgot/page.tsx`, `src/app/api/auth/driver-reset-request/route.ts` |
| **5. Admin Reset UI & API** | Add `reset-driver-password` endpoint, Inbox `Password Resets` tab, and reset button on driver profile | `src/app/api/admin/reset-driver-password/route.ts`, `src/components/admin/screens/PasswordResetsScreen.tsx`, `src/app/admin/inbox/page.tsx`, `src/app/admin/drivers/[id]/page.tsx` |
| **6. In-App Change Password** | Add current-password-verified Change Password flow on `/driver/profile` & first-login prompt | `src/app/driver/profile/page.tsx`, `src/app/driver/page.tsx` |

---

## 6. Verification Checklist

- **Database (`npm run test:db`):** Confirm `driver` and `anon` cannot `SELECT`/`INSERT`/`UPDATE` `password_reset_requests` directly; `admin` can read and resolve requests.
- **Security / API:**
  - Non-admin calling `/api/admin/reset-driver-password` gets `403`.
  - Passing an admin's auth ID to `/api/admin/reset-driver-password` gets `403`.
  - Unknown email on `/login/forgot-password` and unknown username on `/login/driver/forgot` return the exact same HTTP status and message as valid accounts.
  - `@driverfinance.internal` emails are rejected/ignored by `/api/auth/admin-forgot-password`.
- **End-to-End Flows:**
  - Admin receives recovery email → opens `/login/reset-password` → sets new password → signs in to `/admin`.
  - Driver submits `/login/driver/forgot` → Admin sees badge in **Inbox → Password Resets** → resets password → copies temporary password → Driver logs in at `/login/driver` → prompted to set personal password while keeping any unsynced Dexie entries intact.
