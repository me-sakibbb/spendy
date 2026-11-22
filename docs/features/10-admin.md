# 10. Admin Panel

Release: `MVP` · Status: Not started

Web-only `/admin` for maintaining the catalog and users (architecture.md: apps/web hosts `/admin`).

## Features

### F31. Catalog management `MVP` · Not started

Spec:

- Manage asset source templates (name, type, icon, fee rules)
- Manage fee presets (e.g. bKash cash-out)
- Manage default categories shipped to new users

### F32. User and role management `MVP` · Not started

Spec:

- View users, suspend or reactivate
- Role-based access: admin vs user
- Basic support tools

## Data

- [4.1](../system-design.md#41-identity-and-settings): `user_roles` and the custom access token
  hook that adds `app_role` to the JWT (completes F3, [01-auth.md](01-auth.md)).
- [4.2](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `asset_templates`, `fee_presets`, `default_categories`; writes allowed when `public.is_admin()`.
- Suspend uses Supabase Auth ban from a server route with the service role
  ([7. Security](../system-design.md#7-security)); RLS needs no change.

## Code

Not built. Expected: `apps/web/src/app/admin/` routes plus admin screens (web-only) and server
route handlers for user actions.

## Decisions

- Admin role is a JWT custom claim set by a Supabase custom access token hook (architecture.md).

## Open questions

- Is `/admin` a separate layout (desktop width) or the same phone-width column as the app?
- How is the first admin created (SQL insert into `user_roles`)?
- Editing a default category: does it affect existing users' copies, or only new sign-ups?
- "Basic support tools": which ones (look up a user, resend verification, view counts)?
