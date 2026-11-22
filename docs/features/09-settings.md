# 9. Settings

Release: `MVP` · Status: Done (F30 done; F10 recurring and F2 app lock rows join with their features)

## Features

### F30. App settings and data export `MVP` · Done

Spec:

- Dark mode
- Base currency BDT, English only
- CSV export of transactions
- Toggle for cloud AI features (privacy control)

As built: Settings screen (`/settings`, opened from the top-bar avatar) with:

- Tappable profile row with an Edit name bottom sheet (`displayNameSchema`).
- **Preferences:** Appearance (`system` / `light` / `dark`), Display currency (`BDT` / `USD`), and Smart suggestions (`cloud_ai_enabled`) switch — all backed by optimistic `useUpdateProfile()` mutations on `profiles` so `ThemeProvider`, net worth display, and report insights respond immediately.
- **Organize:** Categories (`/categories`) and Contacts (`/contacts`).
- **Data:** Export transactions (CSV) bottom sheet with Asia/Dhaka date-range presets (`This month`, `Last 3 months`, `This year`, `All time`) and a toggle to include transfers, adjustments & loans. Built client-side from paged `Ledger.listTransactions` fetches via `@spendy/core` (`buildTransactionsCsv`: RFC 4180 escaping, UTF-8 BOM, formula-injection guard, exact bigint decimal formatting) and delivered through `PlatformServices.exportFile` (direct Blob download on web; `expo-file-system` + `expo-sharing` share sheet on Android).
- **Administration** (web-only, visible when JWT `app_role = 'admin'`): Admin panel (`/admin`) shortcut.
- **Danger zone:** Reset all data (`reset_user_data()` RPC) with confirmation bottom sheet, plus Sign out.

Missing: Rows for recurring (F10) and app lock (F2) join with their features.

## Data

- [4.1](../system-design.md#41-identity-and-settings): `profiles`. Cloud AI off skips every AI
  call ([7. Security](../system-design.md#7-security), T7).
- RPCs: `list_transactions` (paged up to 200 rows/page for CSV export), `reset_user_data`.

## Code

| Where                                        | What                                                         |
| -------------------------------------------- | ------------------------------------------------------------ |
| `packages/core/src/csv.ts`, `csv.test.ts`    | Date-range bounds, filename, RFC 4180 CSV builder + tests    |
| `packages/app/src/features/settings/`        | `SettingsScreen`, edit name, preferences, CSV export & reset |
| `packages/app/src/features/profile/hooks.ts` | `useProfile`, optimistic `useUpdateProfile`, `useIsAdmin`    |
| `packages/app/src/features/theme/`           | Theme provider                                               |
| `packages/app/src/provider/services.tsx`     | `PlatformServices.exportFile` contract                       |
| `apps/web/src/app/providers.tsx`             | Browser Blob CSV download implementation                     |
| `apps/mobile/src/lib/export-file.ts`         | Android `expo-file-system` + `expo-sharing` CSV share sheet  |

Routes: `/settings`, `/categories`, `/contacts` (and `/admin` on web for admins).

## Decisions

- 2026-10-25: Theme (light/dark) chosen during onboarding; changeable in Settings.
- 2026-11-22: Added "Reset all data" under Danger zone in Settings (with confirmation bottom sheet) calling `reset_user_data()` RPC to wipe transactions, loans, contacts, budgets, accounts, tags, learned rules, cached insights and custom categories, then re-seed default categories while keeping login and profile.
- 2026-11-23: Settings allows editing display name, theme (`system`/`light`/`dark`), display currency (`BDT`/`USD`) and cloud AI toggle with optimistic profile updates.
- 2026-11-23: CSV export is generated client-side from paged `Ledger.listTransactions` fetches (offline-ready for F12), with date range presets (This month, Last 3 months, This year, All time), an optional toggle for transfers/adjustments/loans (default on), RFC 4180 escaping, UTF-8 BOM, formula-injection guard, and full columns (`date, time, kind, account, amount, currency, base_amount_bdt, rate_to_base, category, peer_account, note, tags, source`).
- 2026-11-23: Web delivers CSV via direct Blob download; Android writes to cache and opens the native share sheet via `expo-file-system` + `expo-sharing`.

## Open questions

None.
