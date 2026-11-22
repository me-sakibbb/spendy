# 1. Auth and Security

Release: `MVP` · Status: Partial (F1 and F3 done, F2 not started)

Sign-in, onboarding and keeping every user's data private.

## Features

### F1. Email authentication `MVP` · Done

Spec:

- Supabase email/password sign up and login
- Password reset and email verification
- Session handling on web and mobile

As built:

- Email/password plus Google sign-in. Verification and password reset use typed 6-digit codes
  (`verifyOtp`), not links; email must be verified before use.
- Signed-out flow: Welcome → Get started (name, theme, display currency, cloud AI; a device draft)
  → Sign up → verify code → first account. `complete_onboarding` saves everything atomically.
- One routing status (`useAuthStatus`: signedOut, onboarding, ready). Web: `<AuthGate>` and
  `src/proxy.ts` (session cookie refresh, redirects). Android: `Stack.Protected`.
- Sessions: web in `@supabase/ssr` cookies; Android AES-GCM encrypted in `expo-sqlite/kv-store`
  with the key in `expo-secure-store` (`apps/mobile/src/lib/encrypted-storage.ts`).
- Google: web OAuth redirect to `/auth/callback` (PKCE); Android native picker then
  `signInWithIdToken`. Setup steps are in the root README.

### F2. App lock `MVP` · Not started

Spec:

- Optional biometric or PIN lock on mobile
- Auto-lock after inactivity

Planned (architecture.md): biometrics/PIN; a forgotten PIN means signing out and signing in again
with the password. The Settings screen gets an "App lock" row.

### F3. Per-user data isolation `MVP` · Done

Spec:

- Row-level security (RLS) on every table
- Users can only read and write their own data
- Admin role is separate from regular users

As built:

- RLS on every table, user tables scoped by `(select auth.uid())`.
- `public.user_roles` table (readable only by `supabase_auth_admin` and `service_role`) and
  `public.custom_access_token_hook(event jsonb)` inject `app_role` into JWTs (`supabase/config.toml`).
- `public.is_admin()` reads the `app_role` JWT claim; reference tables allow writes only to admins.
- Admin server routes additionally verify `user_roles` live via the service role so role revocation
  takes effect immediately.

## Data

- [4.1 Identity and settings](../system-design.md#41-identity-and-settings): `profiles`
  (created by `handle_new_user` trigger), `user_roles` (not built), `push_tokens` and
  `notification_prefs` (not built).
- RPC `complete_onboarding`. Security rules: [7. Security](../system-design.md#7-security).

## Code

| Where                                          | What                                 |
| ---------------------------------------------- | ------------------------------------ |
| `packages/core/src/auth.ts`, `profile.ts`      | Zod schemas for auth forms, profile  |
| `packages/app/src/features/auth/`              | Screens, `AuthGate`, session, status |
| `packages/app/src/features/welcome/`           | Welcome screen                       |
| `packages/app/src/features/onboarding/`        | Get started and first-account steps  |
| `packages/app/src/features/preferences-draft/` | Device draft kept until sign-up      |
| `packages/app/src/features/profile/`           | Profile query                        |
| `apps/web/src/proxy.ts`, `app/auth/callback/`  | Session refresh, OAuth callback      |
| `apps/mobile/src/lib/encrypted-storage.ts`     | Encrypted session storage            |
| `supabase/migrations/*_auth_onboarding.sql`    | profiles, `is_admin`, onboarding     |
| `supabase/templates/`                          | Email templates with `{{ .Token }}`  |

Routes: `/welcome`, `/get-started`, `/sign-in`, `/sign-up`, `/verify-email`,
`/forgot-password`, `/reset-password`, `/onboarding`.

## Decisions

- 2026-10-25: Email verification and password reset by 6-digit code; verify before use.
- 2026-10-25: Theme (light/dark) chosen during onboarding; changeable in Settings.
- Sessions on Android are stored encrypted, key in secure store (architecture.md, "Auth and devices").

## Open questions

- F2: PIN length, auto-lock timeout options and whether biometrics can be the only factor.
- F2: Does the lock also apply to the web PWA, or Android only as the spec says?
