# 9. Settings

Release: `MVP` · Status: Partial (screen exists with profile, Categories and sign out)

## Features

### F30. App settings and data export `MVP` · Partial

Spec:

- Dark mode
- Base currency BDT, English only
- CSV export of transactions
- Toggle for cloud AI features (privacy control)

As built: Settings screen (`/settings`, from the top-bar avatar) with the profile row, Categories
and Sign out. Theme, display currency and cloud AI are chosen during onboarding and stored on
`profiles` (`theme`, `display_currency`, `cloud_ai_enabled`); theme is applied by
`packages/app/src/features/theme/`.

Missing: rows to change theme, display currency and cloud AI after onboarding; CSV export. Rows for
recurring (F10), contacts (F27) and app lock (F2) join with their features.

## Data

- [4.1](../system-design.md#41-identity-and-settings): `profiles`. Cloud AI off must skip every AI
  call ([7. Security](../system-design.md#7-security), T7).

## Code

| Where                                   | What                                                |
| --------------------------------------- | --------------------------------------------------- |
| `packages/app/src/features/settings/`   | Settings screen                                     |
| `packages/app/src/features/profile/`    | Profile query                                       |
| `packages/app/src/features/theme/`      | Theme provider                                      |
| `packages/app/src/features/onboarding/` | Where theme, currency and cloud AI are picked today |

Routes: `/settings`, `/categories` (from Settings).

## Decisions

- 2026-10-25: Theme (light/dark) chosen during onboarding; changeable in Settings.
- 2026-11-22: Added "Reset all data" under Danger zone in Settings (with confirmation bottom sheet) calling `reset_user_data()` RPC to wipe transactions, loans, contacts, budgets, accounts, tags, learned rules, cached insights and custom categories, then re-seed default categories while keeping login and profile.

## Open questions

- CSV export: which columns, which date range, and does it include transfers and adjustments?
- CSV on Android: share sheet or save to files? On web: direct download?
- Should export be server-side (large histories) or built from paged client fetches?
