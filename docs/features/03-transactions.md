# 3. Transactions

Release: `MVP` · Status: Partial (F8, F9 done; F10, F11, F12 not started)

Logging income and spending in seconds: the heart of the app (Core 5 #1).

## Features

### F8. Quick add transaction `MVP` · Done

Spec:

- Types: expense, income (transfer is F16)
- Fields: amount, account, category, date/time, note, tags
- Optimized for speed: few taps, smart defaults (last used account, recent categories)

As built: `/add` (modal on Android) opened from the tab bar's + or Home's quick log, with an amount
keypad. Note is required; date defaults to now and can't be in the future. Category defaults to
Auto (F15). Tags are created on first use. Smart defaults come from `quick_add_defaults()` (the
ledger), so every device agrees. `/add?category=<id>` preselects a category.

### F9. Edit, delete, search and filter `MVP` · Done

Spec:

- Edit and soft-delete any entry
- Filter by date range, category, account, tag, amount range, type
- Free-text search on notes

As built: Activity tab lists the selected month as day headings, paged 50 at a time by
`list_transactions` (keyset `occurred_at desc, id desc`, trigram note search). Filters screen:
type, date range, accounts, categories, tags, amount in BDT (on `abs(base_amount)`). Details sheet
with Edit (`/transactions/[id]`) and soft delete with undo toast (no confirm dialog). Transfers
show as one row and edit/delete as a group (F16).

### F10. Recurring transactions `MVP` · Not started

Spec:

- Daily, weekly, monthly and custom schedules
- For rent, salary and subscriptions
- Reminder before due; confirm or auto-post

Planned: `recurring_rules` table (system-design 4.6), a 15-minute job that posts or reminds
(system-design 8), rows tagged `source = 'recurring'` and `recurring_rule_id`. Managed from
Settings.

### F11. Natural-language quick add `MVP` · Not started

Spec:

- Type or speak: "Lunch 250 bkash" becomes a drafted transaction
- User reviews and confirms before saving
- Simple parsing (amount, date) on-device; complex phrasing via cloud AI

Planned ([9. AI pipeline](../system-design.md#9-ai-pipeline)): on-device parse in `packages/core`
first; low confidence + cloud AI on → `/api/ai/parse` (Gemini, rate-limited by `use_ai_quota`,
`ai_usage.kind` already allows `parse` and `categorize`). Voice uses on-device speech-to-text
(MVP). Cloud categorize also joins F15 here.

### F12. Offline-first logging and sync `MVP` · Not started

Spec:

- Log transactions with no connection
- Local database on mobile (SQLite / WatermelonDB)
- Client-generated UUIDs, a pending-changes queue, soft deletes
- Auto-sync when connection returns
- Conflict rule: last write wins, using timestamps
- Visible sync status indicator

Ready for it: client UUIDs (`packages/core/src/uuid.ts`), `updated_at` last-write-wins in every
RPC, soft deletes, `server_seq` on user tables, the `Ledger` interface (Android swaps in a SQLite
implementation), and a `SyncStatus` component in `packages/ui` (not mounted yet).

Missing: expo-sqlite + Drizzle store, `pending_changes` queue, `sync_push` / `sync_pull` RPCs, sync
triggers and the status indicator ([6. Offline sync](../system-design.md#6-offline-sync-android)).

## Data

- [4.4 The ledger](../system-design.md#44-the-ledger): `transactions`, `tags`,
  `transaction_tags`; ledger rules and kinds.
- RPCs: `upsert_transaction`, `delete_transaction`, `restore_transaction`,
  `set_transaction_tags`, `quick_add_defaults`, `list_transactions`.
- Not built: `recurring_rules` (4.6), sync RPCs (6).

## Code

| Where                                                      | What                                      |
| ---------------------------------------------------------- | ----------------------------------------- |
| `packages/core/src/transactions.ts`, `uuid.ts`, `month.ts` | Schemas, UUID v7, Dhaka day/month helpers |
| `packages/app/src/data/ledger.ts`                          | `Ledger` interface (store-agnostic)       |
| `packages/app/src/data/supabase-ledger.ts`                 | Supabase implementation                   |
| `packages/app/src/features/add/`                           | Quick add screen                          |
| `packages/app/src/features/transactions/`                  | Form hooks, edit screen                   |
| `packages/app/src/features/activity/`                      | Activity list, filters, details sheet     |
| `packages/app/src/features/tags/hooks.ts`                  | Tag search and create                     |
| `supabase/migrations/*_transactions_*.sql`                 | Ledger RPCs and list                      |

Routes: `/activity` (tab), `/activity/filters`, `/add`, `/transactions/[id]`.

## Decisions

- 2026-10-29: Expense/income can't be future-dated; planned items belong to recurring.
- 2026-10-29: Tags are created on first use from quick add.
- 2026-10-29: Quick add defaults derive from the ledger, not per-device storage.
- 2026-10-29: Offline rows keep the device's cached FX rate; web uses the server's rate.
- 2026-10-29: Delete is a soft delete with undo; no confirm dialog.
- 2026-10-29: Activity amount filter is in BDT, on abs(base_amount), for every row.
- 2026-10-31: Note is mandatory on expense/income; date is optional (defaults to now).
- 2026-11-23: Non-cash expenses offer an optional transaction fee defaulting to 0 (hidden/zeroed for Cash or Income), written as a linked `fee` row under Fees & Charges (`group_id = expense.id`), shown in Activity and edited/deleted together like transfer fees.

## Open questions

- F10: Custom schedules: which shapes are needed (every N days/weeks, specific weekdays, last day of
  month)? Does an auto-posted row skip future-date checks only at post time?
- F10: Reminders need push delivery (not built yet; see F20). Build push infra here or with F20?
- F11: Which phrasings must work on-device (amount, account alias, date words), and what is the
  confidence rule for calling cloud AI?
- F12: Order of work: sync engine before or after F10/F11? It changes how those features write.
