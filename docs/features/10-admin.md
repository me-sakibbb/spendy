# 10. Admin Panel

Release: `MVP` · Status: Done

Web-only `/admin` for maintaining the catalog and users (architecture.md: apps/web hosts `/admin`).

## Features

### F31. Catalog management `MVP` · Done

Spec:

- Manage asset source templates (name, type, icon, fee rules)
- Manage fee presets (e.g. bKash cash-out)
- Manage default categories shipped to new users

As built:

- **Overview** (`/admin`): KPI summary (users, active templates, fee presets, default categories), quick links, and cached `USD/BDT` FX rate status.
- **Asset templates** (`/admin/templates`): full CRUD, icon/color pickers (`ACCOUNT_ICONS`, `ACCOUNT_COLORS`), asset dropdown (`assets`), active toggle, atomic reordering (`reorder_asset_templates`), and safe delete confirmation.
- **Fee presets** (`/admin/fees`): filter by template or global, full CRUD for `fixed`, `percent` (with optional min/max), and `tiered` rules with exact minor-unit conversion (`toFeePresetRule`), live fee calculator preview (`transferFee`), active toggle, atomic reordering (`reorder_fee_presets`), and delete.
- **Default categories** (`/admin/categories`): `Expense | Income` tree view, parent & subcategory CRUD, icon/color pickers (`CATEGORY_ICONS`, `CATEGORY_COLORS`), automatic subcategory color inheritance (`check_default_category`, `sync_default_category_children_color`), system-key delete protection (`guard_default_category_delete`), and sibling reordering (`reorder_default_categories`). Changes apply to new sign-ups and data resets without overwriting existing users' categories.

### F32. User and role management `MVP` · Done

Spec:

- View users, suspend or reactivate
- Role-based access: admin vs user
- Basic support tools

As built:

- `public.user_roles` table + `public.custom_access_token_hook(event jsonb)` injecting `app_role` into JWTs (completing F3), configured in `supabase/config.toml`.
- Defense-in-depth route protection: `apps/web/src/proxy.ts` checks `app_role === 'admin'`; `apps/web/src/app/admin/layout.tsx` and `/api/admin/*` routes call `verifyAdmin()` which validates both the JWT claim and a live service-role lookup of `user_roles` + ban status.
- **Users & roles** (`/admin/users`): KPI strip, search (name/email/ID), role & status filters, paginated table, and a detail slide-over with per-user live counts (`admin_user_stats` RPC: accounts, transactions, budgets, loans, contacts), Suspend/Reactivate (Supabase Auth ban), Promote/Demote admin (blocking self-suspend, self-demote and removing the last admin), and support actions (resend email verification code, send password reset code).
- **Allowed emails** (`/admin/allowed-emails`): global invite-only toggle (`app_settings.allowlist_enabled`, default ON), KPI cards (allowed, registered, pending invite), search & status filter, single/bulk email add with optional note, and remove with immediate session revocation (`admin_revoke_sessions_for_email`). Enforced on sign-up (`before_user_created_hook`) and login/token refresh (`custom_access_token_hook`); admins always retain access.

## Data

- [4.1](../system-design.md#41-identity-and-settings): `user_roles` and `custom_access_token_hook`
  adding `app_role` to the JWT (completes F3, [01-auth.md](01-auth.md)).
- [4.2](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `asset_templates`, `fee_presets`, `default_categories`; writes allowed when `public.is_admin()`.
- Triggers & RPCs (`supabase/migrations/20261122184849_admin_roles_and_catalog.sql`):
  `check_default_category`, `sync_default_category_children_color`, `guard_default_category_delete`,
  `reorder_asset_templates`, `reorder_fee_presets`, `reorder_default_categories`, `admin_user_stats` (service-role only).
- Suspend uses Supabase Auth ban from a server route with the service role
  ([7. Security](../system-design.md#7-security)); RLS needs no change.

## Code

| Where                                                            | What                                                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `supabase/migrations/20261122184849_admin_roles_and_catalog.sql` | `user_roles`, JWT hook, catalog triggers/RPCs, user stats RPC  |
| `packages/core/src/admin.ts`, `admin.test.ts`                    | Zod schemas, fee rule form ↔ JSON conversions + unit tests     |
| `apps/web/src/lib/supabase/admin.ts`                             | Server-only service-role Supabase client                       |
| `apps/web/src/lib/admin/auth.ts`, `types.ts`, `users.ts`         | `verifyAdmin` / `requireAdminApi`, user hydration helpers      |
| `apps/web/src/proxy.ts`                                          | Edge/middleware `/admin` guard on JWT `app_role`               |
| `apps/web/src/app/api/admin/users/**`                            | `GET` list, `GET`/`PATCH` user actions, `POST` support tools   |
| `apps/web/src/components/admin/`                                 | Desktop `AdminShell`, Midnight Mint admin UI primitives, hooks |
| `apps/web/src/app/admin/**`                                      | Layout + Overview, Templates, Fee Presets, Categories, Users   |

Routes (web-only): `/admin`, `/admin/templates`, `/admin/fees`, `/admin/categories`, `/admin/users`, `/admin/allowed-emails`.

## Decisions

- Admin role is a JWT custom claim (`app_role`) set by a Supabase custom access token hook (architecture.md).
- 2026-11-23: `/admin` uses a desktop-width sidebar layout (responsive on smaller viewports) separate from the phone-width app column, plus a web-only "Admin panel" shortcut in Settings when `app_role = 'admin'`.
- 2026-11-23: Editing `default_categories` affects only new sign-ups and users who run "Reset all data"; existing users' customized categories are never overwritten. System categories (`fees`, `other`, `income_other`) cannot be deleted.
- 2026-11-23: First admin is bootstrapped via a SQL insert into `public.user_roles`. Admin API routes guard against self-suspension, self-demotion and removing the last admin, and double-check `user_roles` live for immediate revocation.
- 2026-11-23: F32 support tools include user search/filtering, per-user usage counts (accounts, transactions, budgets, loans, contacts), Suspend/Reactivate (Supabase Auth ban), Promote/Demote admin, Resend verification email, and Send password reset code.
- 2026-11-23: Email allowlist (`/admin/allowed-emails`) blocks both new sign-ups (`before_user_created_hook`) and existing non-allowed users (`custom_access_token_hook`), with an admin on/off toggle (default ON), auto-seeding of existing users on migration, admin bypass, and immediate session revocation on removal.

## Open questions

None.
