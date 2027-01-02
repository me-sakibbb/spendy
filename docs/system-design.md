# Spendy: System Design

Status: draft v1 (2026-10-25). Builds on [architecture.md](./architecture.md) (stack and tooling
decisions) and [features/](./features/README.md) (feature IDs). This document defines
the data model, the money rules, sync, background jobs and performance targets. Migrations
must follow it; change this document first when the design changes.

## 1. Goals and constraints

- **Many users, private data.** Every user's financial data is visible only to them (F3).
  No sharing between users. Design for a large user base from day one.
- **Instant feel.** Logging a transaction takes a few taps and never waits on the network.
- **Exact money.** Integers only (T1). Balances and reports always agree with the ledger.
- **Offline on Android** (F12), online on web.
- **Cheap to run.** Supabase + Vercel free/low tiers early on; no per-request third-party calls
  from clients (prices and FX are cached server-side).

### Performance budgets

| Interaction                             | Target                                 |
| --------------------------------------- | -------------------------------------- |
| App open to home screen (warm, Android) | < 1 s, data from local SQLite          |
| Save a transaction (Android)            | < 100 ms, local write first            |
| Save a transaction (web)                | Optimistic UI < 16 ms, server < 500 ms |
| Any scroll or animation                 | 60 fps                                 |
| Home / reports query on server          | < 50 ms p95 (pre-aggregated)           |
| Web first load (mobile 4G)              | LCP < 2.5 s                            |

## 2. System overview

```
 Android app (Expo)                       Web app (Next.js PWA)
 ┌──────────────────────┐                 ┌──────────────────────┐
 │ UI (packages/app,ui) │                 │ UI (packages/app,ui) │
 │ core logic           │                 │ core logic           │
 │ SQLite (Drizzle)     │                 │ TanStack Query cache │
 │ sync engine          │                 └──────────┬───────────┘
 └──────────┬───────────┘                            │
            │ push/pull RPC (JWT)                    │ supabase-js (JWT), RLS
            ▼                                        ▼
 ┌──────────────────────────── Supabase ────────────────────────────┐
 │ Auth (email, Google) ─ custom access token hook (role claim)     │
 │ Postgres 17: ledger, aggregates, RLS on every table              │
 │ pg_cron ─▶ Edge Functions: recurring, reminders, prices, FX,     │
 │                            alerts, daily summary, month end      │
 └───────────────────────────────┬──────────────────────────────────┘
                                 │ service role (server only)
 ┌───────────────────────────────┴──────────────────────────────────┐
 │ Vercel: Next.js route handlers ─ /api/ai/* (Gemini), /admin      │
 └──────────────────────────────────────────────────────────────────┘
 External (server-side only): Gemini API, Binance public API, FX API, Expo Push, Web Push
```

## 3. Money, currency and time

- **Minor units.** Every amount is a `bigint` in the smallest unit of its asset.
  `assets.scale` gives the decimals: BDT 2, USD 2, USDT 6, BTC 8, other coins at most 8.
  Crypto is capped at 8 decimals so `bigint` covers 92 billion coins; dust below that is truncated.
- **Base value.** Every ledger row also stores `base_amount` in BDT poisha, computed when the row
  is written: fiat via the FX rate at that time, crypto via the cached price at that time. Reports,
  budgets and safe-to-spend use `base_amount`, so they never change when rates move (decision:
  rate at transaction time).
- **No cross-currency transactions.** A transaction's amount is always in its account's asset.
  USD spending goes through a USD account (decision 2026-10-25). Transfers (F16) may join accounts
  of different assets: each leg stays in its own account's asset, the user enters both the sent and
  the received amount, and each leg gets its own `base_amount` (decision 2026-11-03).
- **Rates** are stored as `numeric(30,12)` (exact decimals); money never is.
- **Time.** Timestamps are `timestamptz`. Days and months are computed in `Asia/Dhaka`.
  Budget months are calendar months.
- **Display toggle** (BDT/USD) converts base values at today's rate for display only.

## 4. Data model

Conventions for every user-owned table:

| Column       | Type        | Notes                                                               |
| ------------ | ----------- | ------------------------------------------------------------------- |
| `id`         | uuid        | Generated on the client (v7, time-ordered) so offline works         |
| `user_id`    | uuid        | `auth.users.id`; set by default from `auth.uid()`                   |
| `created_at` | timestamptz | Client time of creation                                             |
| `updated_at` | timestamptz | Client time of last edit; used for last-write-wins                  |
| `deleted_at` | timestamptz | Soft delete (F9, F12); null = live                                  |
| `server_seq` | bigint      | Set by trigger from one global sequence on every write; sync cursor |

### 4.1 Identity and settings

- **profiles** `(id = auth uid, display_name, display_currency, theme ('light'|'dark'|'system'),
cloud_ai_enabled, sms_parse_mode ('ai'|'on_device'|'off'), onboarding_completed_at, created_at, updated_at)`. Created by trigger on sign-up
  (Google sign-ups get `display_name` from their metadata), which will also copy the default
  categories (4.3) once F13 lands. Theme is chosen during onboarding. Onboarding finishes through the
  `complete_onboarding` RPC, which saves preferences (including `sms_parse_mode`, defaulting to `'off'`) and the first account in one transaction.
- **user_ai_settings** `(user_id = auth uid, gemini_api_key?, updated_at)`: per-user AI settings (RLS-protected so each user can store their own Google AI Studio / Gemini API key for server-side auto-transaction parsing without exposing it on `profiles`).
- **user_roles** `(user_id, role, created_at)` with role `admin`. Read only by
  `custom_access_token_hook` (via `supabase_auth_admin`), which injects `app_role` into the JWT,
  and managed server-side with the service role. Never readable or writable directly by clients.
- **app_settings** `(id = 1, allowlist_enabled, updated_at, updated_by)` and **allowed_emails**
  `(email, note, added_by, created_at)`: invite-only access control managed by admins (`/admin/allowed-emails`).
  Readable only by `supabase_auth_admin` (Auth hooks) and `service_role`. Enforced on sign-up via
  `before_user_created_hook` and on login/refresh via `custom_access_token_hook`; admins always
  retain access. Removing an email calls `admin_revoke_sessions_for_email` (service-role only) to
  invalidate active non-admin sessions immediately.
- **push_tokens** `(user_id, token, kind ('expo'|'webpush'), device_id, last_seen_at)`.
- **notification_prefs** `(user_id, daily_summary_at, budget_alerts, loan_reminders, recurring_reminders)`.

### 4.2 Reference data (admin-managed, readable by all signed-in users)

- **assets** `(code, kind ('fiat'|'crypto'), scale, name, binance_symbol)`.
- **asset_templates** `(id, name, type, icon, color, default_asset, sort_order, active)` (F7).
  `type`: `cash | mobile_wallet | bank | crypto_exchange | custom`.
- **fee_presets** `(id, template_id, name, kind ('fixed'|'percent'|'tiered'), params jsonb, asset,
sort_order, active)` (F17). Money values are minor units of `asset` as strings, percentages exact
  decimal strings (1.395% can't be whole basis points): fixed `{amount}`; percent
  `{percent, min?, max?}`; tiered `[{up_to?, amount | percent}]` (first tier whose inclusive `up_to`
  covers the amount, else the last). `valid_fee_params` checks the shape. Seeded with bKash, Nagad
  and Rocket cash-out rates; the transfer form offers the From account's template's presets.
- **default_categories** `(id, parent_id, kind, name, icon, color, sort_order, system_key)` (F13).
  Subcategories are one level deep and inherit their parent's color (`check_default_category`).
  System rows (`fees`, `other`, `income_other`) cannot be deleted (`guard_default_category_delete`).
  Admin edits apply to new sign-ups and users who run `reset_user_data()`; existing users'
  `categories` rows are never overwritten. Atomic reordering uses admin-guarded RPCs
  (`reorder_asset_templates`, `reorder_fee_presets`, `reorder_default_categories`).
- **fx_rates** `(base, quote, rate, source, fetched_at)` and **crypto_prices**
  `(symbol, price_usdt, fetched_at)`. Written only by Edge Functions.

### 4.3 Accounts and categories

- **accounts** `(id, user_id, template_id?, name, type, asset, icon, color, sort_order,
opening_balance, archived_at, include_in_net_worth)` (F4, F5). For `crypto_exchange` accounts
  `asset` is the quote asset (USDT) and the account can hold several coins (until F33 it holds
  USDT only). `type`, `asset` and `opening_balance` are fixed after creation (guard trigger);
  corrections go through reconcile. Created through the `create_account` RPC (catalog template, or
  custom: cash/mobile_wallet/bank/custom in BDT/USD), which `complete_onboarding` also uses.
  `reorder_accounts(ids)` sets `sort_order`. Archived accounts are left out of net worth.
- **account_balances** `(account_id, asset, user_id, balance, cost_base)`: cached balance per asset,
  seeded with `opening_balance` when the account is created and moved by trigger from the
  ledger. Clients can only read it. `cost_base` is the average-cost basis in BDT (F34).
- **Reconcile (F5, F33, F34)**: `reconcile_account(id, actual, note?, asset?, rate_to_base?)`
  writes one `adjustment` row for the difference on `asset` (defaults to the account's own asset;
  crypto exchange accounts allow any `crypto` asset in `assets`), valued with `to_base_at` using
  `rate_to_base` if supplied (e.g. "Add holding" with an explicit average buy price) or else the
  latest cached rate (`base_rate`: BDT 1, USD and USDT at USD/BDT, other coins at price_usdt ×
  USD/BDT). USDT counts as 1 USD.
- **categories** `(id, user_id, parent_id?, kind ('expense'|'income'), name, icon, color,
sort_order, archived_at, system_key?)` (F14). Copied from `default_categories` at sign-up
  (`seed_user_categories`, also run once for users who signed up before F13) so users can rename
  and archive freely. `system_key` marks rows the app relies on: `fees`, `other`, `income_other`.
  Subcategories are one level deep and share their parent's kind.
- **Category management (F14)**: `create_category(id, kind, parent_id, name, icon, color)`,
  `update_category(id, name, icon, color)`, `set_category_archived(id, archived)` and
  `reorder_categories(ids[])` (one sibling list). Kind and parent are fixed after creation
  (`guard_category_update`). System categories can be edited but never archived. Subcategories
  take their parent's color; a parent's new color is copied to them. Archiving a parent archives
  its live subcategories with the same `archived_at`, and restoring it brings back exactly those;
  a subcategory can't be restored while its parent is archived.

### 4.4 The ledger

**transactions**: one row per effect on one account and asset. Multi-leg operations share a `group_id`.
The table exists since the wallets migration (only `adjustment` rows so far). `category_id`,
`merchant`, `loan_id`, `recurring_rule_id` and `realized_pnl_base` are added, with their foreign
keys, by the features that own them (F8/F13, F28, F10, F34).

| Column                 | Notes                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `account_id`, `asset`  | Where the money moved                                                                  |
| `kind`                 | See table below                                                                        |
| `amount`               | Signed minor units: positive increases the account                                     |
| `base_amount`          | Signed BDT poisha at transaction time                                                  |
| `rate_to_base`         | Rate used for `base_amount` (null for BDT); user can override (F35)                    |
| `category_id`          | Expense/income/fee only                                                                |
| `occurred_at`          | When it happened (user-editable)                                                       |
| `note`, `merchant`     | Free text; `merchant` feeds auto-categorization                                        |
| `group_id`             | Links legs of transfers, fees, trades, loans                                           |
| `loan_id`              | For loan, repayment and interest rows                                                  |
| `loan_amount`          | Unsigned minor units in `loans.asset` when a repayment/write-off uses another currency |
| `recurring_rule_id`    | When generated by F10                                                                  |
| `receivable_id`        | For `disburse_hold`, `disburse_out` and receivable receipt `income` rows (F53-F54)     |
| `disbursement_item_id` | Optional link to an itemized `disbursement_items` row (F54)                            |
| `split_expense_id`     | Links your `expense` leg, `fee` leg, and friends' `loan_out` legs (F55)                |
| `realized_pnl_base`    | On crypto sell legs (F34)                                                              |
| `source`               | `manual                                                                                | nl  | voice | receipt | recurring | sms` |

| `kind`                                 | Sign  | In spending/income reports  | Created by                                                                      |
| -------------------------------------- | ----- | --------------------------- | ------------------------------------------------------------------------------- |
| `expense`                              | −     | Spending                    | Quick add (F8, F11), Split bill share (F55)                                     |
| `income`                               | +     | Income                      | Quick add, Receivable receipt (F53), Variance settle (F54)                      |
| `fee`                                  | −     | Spending ("Fees & Charges") | Transfer/trade/expense/loan/disbursement fee (F8, F17, F28, F29, F36, F54, F55) |
| `transfer_out` / `transfer_in`         | − / + | No                          | Transfer (F16), same `group_id`                                                 |
| `adjustment`                           | ±     | No                          | Reconcile (F5)                                                                  |
| `loan_out` / `loan_in`                 | − / + | No                          | Lend / borrow (F28), Split bill friend share (F55)                              |
| `repay_in` / `repay_out`               | + / − | No                          | Repayment (F29)                                                                 |
| `disburse_hold` / `disburse_out`       | ± / − | No                          | Receivable disbursement hold & payout (F54)                                     |
| `trade_out` / `trade_in`               | − / + | No                          | Crypto conversion (F36)                                                         |
| `interest_income` / `interest_expense` | + / − | Yes                         | Loan interest (F43, v1.1)                                                       |

Rules:

- A transfer is always written as one group (out leg, in leg, optional fee leg) in a single
  transaction or sync batch. Editing or deleting one leg edits or deletes the group (F16).
- Balances: trigger on `transactions` updates `account_balances` by the delta between the old
  and new row (insert, update, soft delete, restore), so the cache always matches the ledger.
  A deferred constraint trigger (`account_balances_non_negative`) prevents any write from
  leaving an account/asset balance negative (raising `22023` `'Insufficient balance'`), while
  still permitting inflows to recover any pre-existing negative balance.
  A nightly job re-derives balances and alerts on any mismatch.
- Crypto average cost (F34): a buy adds quantity and its BDT cost to `cost_base`; a sell removes
  cost in proportion and writes `realized_pnl_base`. Recomputed by the server in `occurred_at` order
  when back-dated rows arrive through sync.
- Expense, income and fee rows need a category of the matching kind (`fee` uses an expense
  category; transfer fees use the user's `fees` system category). Expense, income, transfer and
  fee rows can't be dated in the future (`occurred_at ≤ now()`, with 5 minutes of clock skew
  allowed). `transfer_out` and `fee` amounts are negative, `transfer_in` positive, and transfer
  legs always carry a `group_id` (`check_transfer_leg`).
- **tags** `(id, user_id, name)`, unique per user ignoring case, and **transaction_tags**
  `(transaction_id, tag_id, user_id)` with primary key `(transaction_id, tag_id)`. Both carry the
  user-table columns (timestamps, `deleted_at`, `server_seq`) so they sync like any other row.
  Tags are created on first use ("type to create or pick").

#### Ledger writes

Clients never insert expense/income rows directly; they go through RPCs that run as the caller
(RLS applies) and take money as text:

- `upsert_transaction(id, kind, account_id, amount, category_id, occurred_at, note, tags[],
rate_to_base?, source, updated_at, fee_amount?, fee_id?)`: inserts or updates one expense/income row, its tags, and (for non-cash expenses with `fee_amount > 0`) a linked `fee` row on the same account under `fees` ("Transaction fee", `group_id = id`) in one transaction. Expense and income need a non-empty note. Last write wins: an update whose `updated_at` is not newer than the stored row
  is ignored. `amount` is unsigned; the sign comes from `kind`. `base_amount` uses the given
  `rate_to_base` (Android offline: the device's cached rate) or else the latest server rate (web).
  `sync_push` (6) reuses it.
- `delete_transaction(id, updated_at)` / `restore_transaction(id, updated_at)`: soft delete and
  undo (including any linked `fee` row in the same group; accepts either the expense or fee id),
  with the same last-write-wins check.
- `upsert_transfer(group_id, out_id, in_id, fee_id, from_account_id, to_account_id, amount,
received_amount, fee_amount, occurred_at, note, updated_at, fee_note?, from_rate?, to_rate?,
source)` (F16, F17): writes the out leg, the in leg and (fee > 0) a fee leg on the From account
  in one transaction. Same asset: received equals amount. The note is optional; the fee leg's note
  is the preset name or "Transfer fee". Last write wins on the out leg; an edit to fee 0
  soft-deletes the fee leg, a later fee revives it.
- `delete_transfer(group_id, updated_at)` / `restore_transfer(group_id, updated_at)`: soft delete
  every live leg with one `deleted_at`; restore brings back exactly the legs with that `deleted_at`.
- `upsert_trade(group_id, out_id, in_id, fee_id, from_account_id, from_asset, to_account_id,
to_asset, amount, received_amount, fee_amount, occurred_at, note, updated_at, from_rate?,
to_rate?, source)` (F36): atomic crypto conversion (`trade_out`, `trade_in`, optional `fee` leg
  on the From account under `fees` with note `"Trade fee"`). At least one side must be `crypto`.
  BDT ↔ crypto trades use the exact BDT amount as cost/proceeds unless overridden; crypto ↔ crypto
  swaps value `trade_out` in BDT and roll that BDT cost into `trade_in`. Last write wins on
  `trade_out`. `delete_trade` / `restore_trade` mirror transfer delete/restore.
- `recompute_crypto_cost_basis(account_id, asset)` (F34): server trigger (`AFTER INSERT/DELETE`
  and `UPDATE OF account_id, asset, kind, amount, base_amount, occurred_at, deleted_at`) replays
  opening balance + live ledger rows in `(occurred_at, created_at, id)` order for `crypto` assets,
  updating `account_balances.cost_base` and writing `realized_pnl_base` on `trade_out` legs.
  Non-trade outflows reduce `cost_base` proportionally without writing realized P&L.
- `quick_add_defaults()`: the last used account and the most recently used categories per kind
  (F8 smart defaults), read from the ledger so every device agrees.

Activity lists come from `list_transactions(start, end, filters…, cursor)`, paged by the keyset
`(occurred_at desc, id desc)` (50 per page); note search uses a trigram index. Each transfer or
crypto trade is one row: its out leg with the in leg as `peer_*`, or the in leg (out leg as peer)
when the account filter matches only the destination. Fee legs are ordinary rows; the Expense type
filter includes them.

### 4.5 Budgets

- **budgets** `(id, user_id, month (date, 1st), category_id? (null = overall), amount_base,
rollover_base, source ('manual'|'suggestion'))`, one row per `(user_id, month, category_id)`
  including removed ones (nulls not distinct), so setting a removed budget again revives its row
  and keeps its accepted rollover (F18). Month and category are fixed after creation
  (`check_budget`); a category budget needs a live expense category. Effective limit =
  `amount_base + rollover_base`. Amounts are BDT poisha.
- **Each month has its own budgets.** Nothing is copied automatically: an empty month offers
  "Copy last month", "Use suggestions" (F22) or "Start blank". Writes go through
  `upsert_budgets(month, items[{id, category_id, amount, source}], updated_at)` (one or many,
  last write wins per row) and `delete_budget(id, updated_at)` (soft delete; undo re-sets it).
- Budgets can be set at any level. A parent's actual includes its subcategories; a subcategory
  budget is tracked separately and also counts inside its parent. The UI warns when children's
  budgets add up to more than the parent's. Actual = expense + fee rows (`budget_spent`).
- **rollover_decisions** `(user_id, from_month, category_id, amount_base, accepted)` (F21), one per
  finished month and budget key. Nothing rolls over without an accepted decision. On the current
  month, once its budgets exist, the Budgets tab lists last month's budgets that have a budget
  this month: each leftover (positive) or overspend (negative) can be carried or skipped.
  `decide_rollovers(from_month, items[{category_id, accepted}], updated_at)` computes the leftover
  on the server and sets the next month's matching budget's `rollover_base` to it.
- **budget_alert_log** `(user_id, budget_id, threshold (80|100), created_at, sent_at?)`, unique per
  budget and threshold, so each alert fires once (F20). Triggers on the ledger and on budgets queue
  a row (`sent_at` null) when the current month's spending reaches a threshold; the push job
  (system-design 8) sends and stamps them. Raising a budget later doesn't re-arm an alert.
- **budget_items** `(id, user_id, month (date, 1st), kind ('expense'|'income'), category_id,
amount_base, note?, source ('manual'|'recurring'|'suggestion'), recurring_rule_id?,
occurrence_count?)` (F18): persisted planned transactions that back category budgets without
  touching account balances or actual spending. A partial unique index
  `(user_id, month, recurring_rule_id) where recurring_rule_id is not null` guarantees each active
  recurring rule is auto-added at most once per month (soft-deleting leaves a tombstone so a
  removed recurring item is not re-added for that month). An `after insert or update or delete`
  trigger (`sync_budget_from_items`) keeps each `kind = 'expense'` category row in `budgets` equal
  to the sum of its live `budget_items` (reviving/soft-deleting `budgets` while preserving
  `rollover_base` and firing `budgets_queue_alerts`); `kind = 'income'` items stay in
  `budget_items` and pair with `monthly_totals` for received-vs-planned progress. Writes go through
  `upsert_budget_items(month, items, updated_at)` and `delete_budget_item(id, updated_at)`.

### 4.6 Recurring, loans, contacts

- **recurring_rules** `(id, user_id, kind ('expense'|'income'), account_id, asset, amount, category_id,
note, tags[], freq ('daily'|'weekly'|'monthly'|'yearly'|'custom'), interval_unit, interval_count,
by_weekday[], by_monthday (-1 = last day), next_due_date (Dhaka date), mode ('confirm'|'auto'),
remind_days_before, ends_at, remaining_occurrences, paused_at, last_posted_at, last_due_date,
occurrence_count)` (F10). Managed via `upsert_recurring_rule`, `delete_recurring_rule` /
  `restore_recurring_rule`, `set_recurring_rule_paused`, `confirm_recurring_occurrence` (editable
  amount/account/date for variable bills), and `skip_recurring_occurrence`.
- **recurring_reminder_log** `(id, user_id, recurring_rule_id, kind ('due_soon'|'due_today'|'overdue'|'auto_posted'),
due_date, created_at, sent_at?)`, unique per `(recurring_rule_id, kind, due_date)` (F10).
  Populated by the 15-minute `process_due_recurring_rules()` `pg_cron` job; push delivery joins with F20.
- **contacts** `(id, user_id, name, phone?, source ('manual'|'phone'))` (F27). Deleting a contact
  with open/partial loans is blocked (`delete_contact`); contacts with only settled or no loans can
  be soft-deleted while keeping historical loans readable.
- **loans** `(id, user_id, contact_id, direction ('lent'|'borrowed'), account_id, asset, principal,
opened_at, due_at?, note, interest jsonb?)` (F28, F29, F43). Outstanding = `max(0, principal −
repayments)`; overpayments are allowed and mark the loan `settled` with 0 remaining (no reverse
  debt). Status (`open`, `partial`, `settled`) is derived, never stored. Writes go through
  `upsert_loan`, `delete_loan`/`restore_loan` (soft-deletes/restores the loan and all its
  repayments together), and `upsert_repayment`, `delete_repayment`/`restore_repayment` (same asset
  as the loan). USD accounts are allowed and valued at today's FX rate in net worth.
- **loan_reminder_log** `(id, user_id, loan_id, kind ('due_soon'|'due_today'|'overdue'), due_date,
created_at, sent_at?)`, unique per `(loan_id, kind, due_date)` (F29). Push delivery joins with F20.
- **receivables** `(id, user_id, contact_id?, payer_name?, title, category_id, asset, expected_amount,
expected_at?, note?, is_direct_income, settled_at?)` (F53, F54). Pending receivables do not count as
  income or net worth until received.
- **disbursement_items** `(id, user_id, receivable_id, contact_id?, recipient_name, planned_amount,
due_at?, note?, sort_order)` (F54). Supports both itemized recipients and a single lump-sum item.
- **receivable_reminder_log** `(id, user_id, receivable_id, kind ('due_soon'|'due_today'|'overdue'|'disburse_due'),
due_date, created_at, sent_at?)`, unique per `(receivable_id, kind, due_date)`.
- **split_expenses** `(id, user_id, group_id, account_id, asset, total_amount, my_share, category_id,
occurred_at, due_at?, note, split_mode ('equal'|'custom'))` (F55). Writes `my_share` as `expense`
  and each friend's share as a linked `loans` row (`direction = 'lent'`, `split_expense_id`).

### 4.7 Smart features

- **category_rules** `(user_id, pattern, category_id, hits, last_used_at)`: learned corrections
  (F15). `pattern` is one lowercased note keyword (`noteKeywords` in core); unique per user.
  Synced to the device so most suggestions never leave it; web looks up only the rules for the
  note's keywords. `learn_category_rules(patterns[], category_id, used_at)` runs after a save:
  same category adds a hit, a different one moves the keyword and restarts at one hit.
- **Auto category** (quick add default): `suggestCategory` in core scores learned rules, then
  category names, then built-in keywords (by default category name), and falls back to the kind's
  `other`/`income_other`. Picking a category switches to manual; saves learn unless auto fell
  back to Other. Cloud AI joins as a fallback with F11, following the parse-mode setting.
- **ai_usage** `(user_id, kind, created_at)`: per-user rate limiting of AI endpoints (T3).
  Clients only read it; `use_ai_quota(kind, daily_limit)` claims one call (24-hour window).
- **report_insights** `(user_id, month, text, context_hash, model)`: the latest AI insight per
  month (F23). A derived cache, not synced. `context_hash` covers the model and prompt, so the
  insight is regenerated only when the month's numbers change.
- **sms_senders** `(id, user_id, sender_address, normalized_address, account_id, label?, enabled,
watermark_ms)` (F51, Android-only): user-configured transactional SMS senders mapped to a Spendy
  account. `watermark_ms` is initialized to setup time so only new SMS arriving after setup are
  scanned, using a 60-second safety overlap window on inbox queries.
- **notification_apps** `(id, user_id, package_name, app_name, account_id, label?, enabled,
watermark_ms)` (F51, Android-only): user-configured Android app packages mapped to any non-cash
  Spendy account. `watermark_ms` is initialized to setup time and synced to the native
  `NotificationListenerService` allow-list so only notifications from enabled apps are buffered.
- **sms_imports** `(id, user_id, source_type ('sms'|'notification'|'connector'), sender_id?,
notification_app_id?, connector_id?, connector_meta?, sender_address, sms_hash, android_sms_id?, received_at, raw_body?, status
('pending'|'confirmed'|'dismissed'|'ignored'), kind? ('expense'|'income'|'transfer'|'loan_repayment'|'loan'|'receivable_receipt'|'disbursement'), transfer_direction?, account_id?,
peer_account_id?, asset?, amount?, fee, title?, category_id?, loan_id?, contact_id?, loan_direction?, receivable_id?, disbursement_item_id?, recurring_rule_id?, ai_confidence?, ai_reason?, parse_method ('ai'|'regex'|'none'),
transaction_id?)` (F51, F56): parsed SMS, app-notification, and connector review queue and deduplication log.
  Unique index on `(user_id, sms_hash)` prevents duplicates across scans. OTPs and non-transactional
  messages are stored as `ignored` with `raw_body = null` so codes are never persisted or
  re-scanned.
- **connectors** `(id, user_id, provider ('rapid_pass'), display_name, account_id,
funding_account_id?, external_id?, config, enabled, last_synced_at?, watermark_ms)` (F56):
  external app/card connectors (starting with Dhaka Rapid Pass / MRT Pass via Android NFC-F FeliCa
  - optional `com.bd.rapidpass.app` notification watch). Imports queue into `sms_imports` with
    2-layer cross-source deduplication.

### 4.8 Aggregates (for fast reads)

Maintained by triggers in the same transaction as the ledger write:

- **daily_totals** `(user_id, day, category_id, kind, total_base)`: daily summary, heatmap (F40).
- **monthly_totals** `(user_id, month, category_id, kind, total_base)`: reports (F23-F26),
  budgets vs actual, suggestions (F22).
- **net_worth_snapshots** `(user_id, day, total_base, accounts_base, receivables_base, payables_base)`:
  daily end-of-day net worth log in BDT poisha (F40), populated at 23:55 Asia/Dhaka via `pg_cron`
  (`snapshot_all_net_worth`) and refreshed for today via `upsert_net_worth_snapshot`.
- `total_base` is the signed sum of live rows' `base_amount` (spending negative), keyed by Dhaka
  day/month. Only `expense`, `income` and `fee` rows (the kinds that carry a category) are
  aggregated; interest kinds join with F43. Clients can only read them.

Reports read these tables, never scan the ledger.

## 5. Core calculations (packages/core)

All pure TypeScript functions, unit-tested, shared by both apps and mirrored in SQL only where
the server must compute (alerts, summaries).

- **Safe to spend today (F19).** With overall budget `B` (+ accepted rollover), spending before
  today `S`, spending today `T` and days left including today `D`:
  `daily_allowance = (B − S) / D`, `safe_today = daily_allowance − T`.
  The allowance is fixed for the day, so the number only moves when the user spends. Rounded
  down to the poisha; the Home card recalculates at Dhaka midnight. Below zero,
  the home card shows the overspend and tomorrow's reduced allowance. Without an overall budget,
  the sum of all category budgets (top-level and subcategories) is used; with no budgets, the card asks the user to set one.
- **Net worth (F6).** Sum of `account_balances` valued in BDT (fiat via latest FX, crypto via
  latest price × USDT/BDT) + outstanding loans lent + pre-disbursed receivable advances −
  outstanding loans borrowed − unpaid disbursement liabilities. Lending and repaying never change it;
  pre-disbursing or holding disbursements keeps net worth equal to true net income.
- **Fees (F17).** `fee(amount, preset)` handles fixed, percent (with min/max) and tiered presets,
  rounding half-up to the minor unit.
- **Budget suggestions (F22).** Median of the complete months before the budget month, at most 6
  and starting from the user's first month with spending (so one month of history is enough).
  Months without spending in a category count as zero; a zero median gives no suggestion.
  Overall and top-level categories (including their subcategories) only. Rounded half up to
  ৳50 below ৳2,000, ৳100 below ৳10,000, else ৳500. Each is accepted, edited or ignored.

## 6. Offline sync (Android)

- The app reads and writes only local SQLite; the UI never waits on the network.
- Each local write also appends to `pending_changes (table, id, op, payload, updated_at)`.
- **Push:** batches of up to 500 changes to the `sync_push` RPC. The server applies each row only if
  `incoming.updated_at > existing.updated_at` (last write wins per row), sets `server_seq`, and
  returns accepted ids. Groups (transfers, trades) are applied atomically.
- **Pull:** `sync_pull(cursor)` returns rows with `server_seq > cursor`, ordered, paged by 1000.
  The cursor is the server sequence, not a clock, so device clock skew can't lose changes.
- **Triggers:** app start, app foreground, network regained, after each local write
  (debounced 2 s), and every 15 min in the background.
- **Status** (F12): synced, syncing, offline with N pending, error. Shown as a small indicator.
- Server-generated rows (recurring auto-posts, fee templates) arrive through the same pull.

The web app talks to Supabase directly with optimistic updates in TanStack Query.

## 7. Security

- RLS on every table (T3). User tables: `user_id = (select auth.uid())` for select, insert,
  update and delete. Written with `(select auth.uid())` so Postgres evaluates it once per query.
- Reference tables: select for `authenticated`; insert, update and delete only when
  `auth.jwt() ->> 'app_role' = 'admin'`.
- Price, FX and log tables are written only by the service role (Edge Functions).
- Suspending a user (F32) uses Supabase Auth's ban from a server route; RLS needs no change.
  Admin routes (`/api/admin/*`) and `/admin` verify both the JWT `app_role` claim and a live
  service-role lookup of `user_roles` so admin revocation takes effect immediately without waiting
  for JWT expiry. Per-user support counts come from the service-role-only `admin_user_stats` RPC.
- Secrets (service role, Gemini key) exist only in Vercel and Edge Function env, never in clients.
- AI requests send only the text being parsed or categorized, never balances or history (T7),
  and are skipped entirely when `cloud_ai_enabled` is false.

## 8. Background jobs (pg_cron → Edge Functions)

| Schedule (Asia/Dhaka)              | Job                                                           | Features  |
| ---------------------------------- | ------------------------------------------------------------- | --------- |
| Every minute                       | Drain alert queue (80%/100% budget crossings from triggers)   | F20       |
| Every 5 min                        | Refresh crypto prices for held symbols                        | F6, F33   |
| Hourly                             | Refresh USD/BDT rate                                          | F35       |
| Every 15 min                       | Post or remind due recurring transactions; loan due reminders | F10, F29  |
| User's chosen time (default 21:00) | Daily summary push                                            | F20       |
| 1st of month, 00:05                | Rollover prompts; budget suggestions for the new month        | F21, F22  |
| Nightly 03:00                      | Re-derive balances and aggregates; report mismatches          | integrity |
| Daily 23:55                        | Snapshot end-of-day net worth (`snapshot_all_net_worth`)      | F40       |

Jobs are idempotent (safe to run twice) and process users in batches.

## 9. AI pipeline

1. Auto-categorization (F15): `POST /api/ai/categorize {note, kind}` (bearer JWT, rate-limited via
   `ai_usage` at 200/day per user). Reads the user's live categories for `kind` and any matching
   learned corrections from `category_rules` (saved only when the user manually picks a category)
   as contextual hints, builds a compact prompt with `categorizePrompt` from core, and calls Groq's
   free tier (`GROQ_API_KEY`, default `qwen/qwen3.8-27b`, keeping Gemini for heavier tasks),
   preferring specific subcategories when clear, parent otherwise. No hardcoded keyword list.
   Triggered live after a 600 ms pause while typing and resolved on Save if still pending. Cloud AI
   off (`cloud_ai_enabled = false`), offline, quota hit or errors fall back to the kind's Other
   category.
2. Natural-language quick add (F11, planned): on-device parsing for amount/date/account aliases,
   cloud fallback via `/api/ai/parse` when confidence is low. The user always confirms the draft
   before it's saved; voice uses Android on-device speech-to-text.
3. Monthly insight (F23): `POST /api/ai/insight {month}` (bearer JWT). Uses Gemini primary
   (`user_ai_settings.gemini_api_key` or `GEMINI_API_KEY`, default `gemini-2.5-flash`) with Groq
   fallback (`GROQ_API_KEY`, `qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`). The route reads the
   month's totals, 5-month baseline, daily spending pace, comparison period, categories &
   subcategories, budgets, largest transactions, frequent spending patterns, fees, net worth
   snapshots, and open loans summary as the caller, builds the prompt with
   `buildInsightInput`/`insightPrompt` from core, and returns the cached insight when its hash
   matches. Auto-generates at most once per Dhaka day, or on demand via a manual Refresh button
   (`force: true`), up to 20 insights per user per day. Cloud AI off, no keys configured, limit
   hit or an error all leave the rule-based insight (`ruleInsight`) in place.
4. Transactional SMS parsing (F51, Android-only): `POST /api/ai/parse-sms {sender, body,
accountId?, accountName, accountAsset, source?, receivedAt?}` (bearer JWT, rate-limited via `ai_usage` at 200/day under
   `parse`). Uses Gemini primary (`user_ai_settings.gemini_api_key` or `GEMINI_API_KEY`, default `gemini-2.5-flash`) with Groq fallback (`GROQ_API_KEY`, `qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`). Reads the user's live categories, matching `category_rules` hints, active accounts (with sender/app aliases), contacts (with server-side phone redaction), open loans (with due dates & split-bill flag), receivables & disbursement items, recurring rules, recent transaction history (last 20, no balances), and top 12 relevant confirmed `sms_imports` examples, builds a compact prompt with `smsParsePrompt` from core, and extracts `isTransactional`, `kind` (`expense`|`income`|`transfer`|`loan_repayment`|`loan`|`receivable_receipt`|`disbursement`), `transferDirection`, `amount`, `fee`, `currency`, clean `title`, entity links, `aiConfidence` (`high`|`medium`|`low`), and `aiReason`. When `sms_parse_mode = 'on_device'`, `cloud_ai_enabled = false`, offline, quota hit, or on error, the app falls back to `parseSmsRegex` in core.

## 10. Scale

- Hot paths are indexed: `transactions (user_id, occurred_at desc) where deleted_at is null`,
  `(user_id, server_seq)`, `(user_id, category_id, occurred_at)`; aggregates are keyed by
  `(user_id, month|day, …)`.
- Reads that power screens hit aggregates or caches, so cost per user stays flat as history grows.
- Clients render long lists with FlashList (virtualized) and page by `occurred_at`.
- Prices and FX are fetched once server-side for everyone, not per user.
- If the ledger grows very large, `transactions` can be hash-partitioned by `user_id` without
  changing the API.

## 11. Decisions log

| Date       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2027-01-02 | F23 monthly insight (`/api/ai/insight`) auto-generates at most once per Dhaka day (plus on-demand `force: true` via the Reports Refresh button), uses Gemini primary (`user_ai_settings.gemini_api_key` or `GEMINI_API_KEY`, default `gemini-2.5-flash`) with Groq fallback (`GROQ_API_KEY`, `qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`), and sends enriched context (6-month baseline, daily spending pace/projections, subcategories, unbudgeted categories, frequent spending habits, fees, net worth trend, and open loans summary) with `INSIGHT_MAX_LENGTH = 380`             |
| 2026-12-30 | Category budgets (F18) are built from persisted planned transactions (`budget_items`, supporting both `expense` and `income` items) grouped by category, with active recurring rules (F10) auto-added per month by actual occurrence count; `sync_budget_from_items` keeps `budgets` expense rows synced from live expense `budget_items`, while the optional manual overall spending cap remains on `budgets` (`category_id = null`) and planned incomes feed the hero plan summary and received-vs-planned tiles                                                                      |
| 2026-12-26 | Connectors (F56) live under `connectors` table and queue into `sms_imports` (`source_type = 'connector'`); Rapid Pass uses Android NFC-F (FeliCa `0x220F`) + optional `com.bd.rapidpass.app` notification watch with 2-layer cross-source deduplication, logging recharges as transfers from a default funding account                                                                                                                                                                                                                                                                  |
| 2026-10-25 | Many users, data private per user; no sharing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-10-25 | No cross-currency transactions; USD only through USD accounts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-10-25 | Budgets at any category level; parents include subcategory spending                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-10-25 | Theme (light/dark) chosen during onboarding; changeable in Settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-10-25 | Crypto quantities capped at 8 decimals                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-10-25 | Adjustments, transfers, loans and trades are excluded from spending/income                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-10-25 | Safe-to-spend allowance fixed per day; only today's spending moves it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-10-25 | Email verification and password reset by 6-digit code; verify before use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-10-25 | Ledger core (transactions, account_balances) built with wallets (F4-F7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-10-25 | Opening balance, type and currency fixed after creation; reconcile instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-10-25 | Archived accounts are left out of net worth                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-10-25 | USDT valued as 1 USD; FX from open.er-api.com, prices from Binance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-10-25 | BDT shown with lakh/crore grouping; other assets international grouping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-10-25 | refresh-rates is called by pg_cron with a shared secret (no JWT)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-10-29 | Default categories (F13) ship with transactions; management UI is F14                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-10-29 | Expense/income can't be future-dated; planned items belong to recurring                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-10-29 | Tags are created on first use from quick add                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-10-29 | Quick add defaults derive from the ledger, not per-device storage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-10-29 | Offline rows keep the device's cached FX rate; web uses the server's rate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-10-29 | Delete is a soft delete with undo; no confirm dialog                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-10-29 | Activity amount filter is in BDT, on abs(base_amount), for every row                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-10-31 | Note is mandatory on expense/income; date is optional (defaults to now)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-10-31 | Quick add category defaults to Auto (on-device + learning; cloud in F11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-11-01 | Category kind/parent fixed after creation; system ones never archived                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-11-01 | Subcategories use parent color; archiving a parent archives its children                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-11-01 | Subcategories collapsed by default (Categories screen and picker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-11-03 | Transfers may cross currencies; user enters sent and received amounts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-11-03 | Transfer fee is a `fee` leg on the From account under Fees & Charges                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-11-03 | Fee presets use decimal percentages; users pick a preset or type the fee                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-11-03 | Transfer note is optional; transfers can't be future-dated                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-03 | Activity shows one row per transfer plus its fee row; either edits all                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-11-03 | Budgets are per month; an empty month offers copy, suggestions or blank                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-11-03 | Rollover offers leftovers and overspends, chosen per budget, on the server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-03 | Suggestions need 1+ complete month (median of up to 6); top-level only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-11-03 | Budget alerts are queued in SQL now; push delivery and daily summary later                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-03 | Budgets and safe-to-spend are shown in BDT (base amounts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-04 | Reports live in the Budgets tab (`?view=reports`); F25 is the Budgets view                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-04 | Budgets view: month hero, category ring tiles, unbudgeted spending, starters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-11-03 | The current month compares with the same days of last month                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-11-03 | AI insight is cached per month; month in progress refreshes at most per 6 h                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-11-03 | AI insight context includes aggregates, budgets and top transactions' notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-11-03 | With no income logged, the summary shows "Spent", not "Overspent"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-11-22 | USD loans allowed; repayments match loan currency; valued at today's FX                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-11-22 | Loan overpayment allowed; marks settled (0 remaining), no reverse debt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-11-22 | Loans fully editable; delete cascades soft-delete to repayments with undo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-22 | Block deleting contacts with open loans; loan push reminders deferred (F20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-11-22 | Loans live in Money tab (`Accounts \| Loans`); Net Worth hero shows breakdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-11-22 | Android OTA via EAS Update (`appVersion` policy, background check + reload banner)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-11-23 | CSV export runs client-side via paged `list_transactions` (offline-ready for F12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-11-23 | Android CSV export uses `expo-file-system` + `expo-sharing`; web downloads Blob                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-11-23 | `/admin` uses a desktop sidebar layout (web-only) + admin-only Settings shortcut                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-11-23 | `default_categories` edits affect only new sign-ups and data resets, not existing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-11-23 | First admin bootstrapped via SQL insert into `user_roles`; guard last-admin demote                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-11-23 | Popular crypto coins seeded in `assets` + admin `/admin/assets` manages Binance pairs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-11-23 | Crypto Convert lives on Crypto account detail & Money tab (`/add` stays 3 types)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-11-23 | Existing crypto holdings added via "Add holding" (optional avg cost) + per-coin reconcile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-23 | Crypto trade fees logged as `fee` rows under Fees & Charges (same as F17 transfers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-11-23 | Manual FX override (F35): compact tappable rate pill on all non-BDT forms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-23 | Deleting an account soft-deletes it only; past rows stay intact as Deleted account                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-11-23 | Crypto uses Binance BDT_USD (`fx_rates` USDT/BDT, fallback USD/BDT); fiat USD uses FX API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-23 | Binance coin list read live from Binance API (`/api/markets/binance`); auto-registered on use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-11-23 | Convert crypto button only inside crypto accounts (not on Money/Accounts tab)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-11-23 | Added Stocks (`stock_broker`: US USD + DSE BDT via TradingView API, `stock_prices`, no seed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-11-23 | Added Virtual card (`virtual_card`, pick USD/BDT) and Transit card (`transit_card`, BDT)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-11-23 | F15 auto-categorization uses Groq free tier (`/api/ai/categorize`, `qwen/qwen3.8-27b`, 200/day) instead of hardcoded keyword rules (keeping Gemini for all other AI tasks); manual picks feed `category_rules` as AI hints; live 600ms debounce + resolve on Save; subcategories preferred when clear                                                                                                                                                                                                                                                                                   |
| 2026-11-23 | Money tab Net Worth card hides crypto breakdown (shown only inside crypto exchange accounts); USDT treated as stablecoin (counts in value, excluded from P&L/cost-basis display)                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-11-23 | Outgoing non-cash transactions (expenses, lent loans, repayments paid) offer a transaction fee defaulting to 0 (hidden/zeroed for Cash); saved as a linked `fee` row under Fees & Charges via `group_id` (plus `loan_id` for loans/repayments) so edits, deletes and Activity match transfer fees                                                                                                                                                                                                                                                                                       |
| 2026-11-23 | Loans allow `account_id = null` ("None / No account") for pre-existing/past loans already reflected in balances, with a `BDT \| USD` currency picker (default BDT) and no principal ledger row; repayments still pick an account matching `loans.asset`                                                                                                                                                                                                                                                                                                                                 |
| 2026-11-23 | F10 recurring rules store Dhaka `date` (`next_due_date`), support Expense/Income + Daily/Weekly/Monthly (incl. last day)/Yearly/Custom, auto-post via 15-min `pg_cron` (`process_due_recurring_rules`), queue `recurring_reminder_log` for push, and surface in Home Reminders, Budgets (`Budgets \| Reports \| Recurring`), Quick Add Repeat toggle, and Settings                                                                                                                                                                                                                      |
| 2026-11-23 | Email allowlist (`app_settings.allowlist_enabled`, default ON, + `allowed_emails`) enforced in `before_user_created_hook` (blocks email/OAuth sign-ups) and `custom_access_token_hook` (blocks non-admin logins/refreshes); existing users auto-seeded; admins always bypass; managed at `/admin/allowed-emails` with immediate session revocation on removal                                                                                                                                                                                                                           |
| 2026-11-25 | F51 Android transactional SMS reading uses a local Expo Kotlin module (`SpendySmsModule` + `READ_SMS`), `sms_senders` (sender → account mapping, initialized to setup time with 60s overlap), `sms_imports` (SHA-256 `sms_hash` dedupe, `raw_body = null` for ignored OTPs), and a Home pending-SMS review queue (Confirm / Edit / Dismiss) supporting expense, income, and transfers                                                                                                                                                                                                   |
| 2026-11-25 | F51 SMS parsing mode (`profiles.sms_parse_mode`: `ai` Smart AI via Groq `/api/ai/parse-sms` with regex fallback, `on_device` Private regex-only, `off` disabled) is prompted during Android onboarding and configurable in Settings → Transactional SMS                                                                                                                                                                                                                                                                                                                                 |
| 2026-11-26 | F53-F54 Receivables & Disbursements use cash-based income (`income` leg for your share + `disburse_hold` pass-through for others' share, `disburse_out` for payouts); Money tab upgrades to `Accounts \| Receivables \| Loans`; Net Worth counts `held - disbursed` (`> 0` as payable, `< 0` as pre-disbursed advance); variance settlement reconciles `held ≠ disbursed` into net income                                                                                                                                                                                               |
| 2026-11-26 | F55 Split Costs in Quick Add Expense (`Equal \| Custom`, Contacts + inline quick-add, default +7d payback reminder) writes `my_share` as `expense` (counts in budgets/safe-to-spend) and each friend's share as a linked `loans` row (`direction = 'lent'`, `split_expense_id`), collapsing Activity legs into one clean row                                                                                                                                                                                                                                                            |
| 2026-11-26 | Account balances cannot go negative: enforced via a `DEFERRABLE INITIALLY DEFERRED` constraint trigger (`account_balances_non_negative`) on `account_balances` raising `22023` (`Insufficient balance`) at commit time so multi-leg RPCs and edits check only the final balance                                                                                                                                                                                                                                                                                                         |
| 2026-11-30 | F51 Android app notification listener (`SpendyNotificationListenerService` + `SpendyNotificationModule` + `notification_apps`, `sms_imports.source_type` `'sms' \| 'notification'`) shares `profiles.sms_parse_mode`, `/api/ai/parse-sms` / regex parser, and the Home pending review queue; eligible on all non-cash accounts (including `crypto_exchange` e.g. RedotPay) and combined into `/settings/sms` ("Auto-read transactions")                                                                                                                                                 |
| 2026-12-06 | Portfolio accounts (`crypto_exchange`, `stock_broker`) expose sub-account holding selection in `AccountChips` (parent chips expand holdings rather than selecting the parent wallet), backed by `resolve_account_asset` and optional `p_asset` / `p_from_asset` / `p_to_asset` on `upsert_transfer`, `upsert_transaction`, `upsert_recurring_rule`, and `confirm_recurring_occurrence`; transfers between `USD`, `USDT`, and `USDC` auto-fill `Received` at 1:1 while remaining editable                                                                                                |
| 2026-12-06 | Added `RedotPay` (`virtual_card`, `USD`) under Virtual card in Add account with its USD fee presets (`2.2%` non-USD spend, `1.2%` FX, `1%` conversion); RedotPay BDT alerts convert to USD via `open.er-api.com` `usdBdt` and auto-fill the editable `2.2%` fee                                                                                                                                                                                                                                                                                                                         |
| 2026-12-06 | Money tab & `AccountChips` auto-group any account type with 2+ active accounts under its parent category (e.g. `Bank accounts`, `Virtual cards`, `Mobile wallets`) with a shared `/accounts/group/[type]` detail screen showing combined total, sub-accounts, and combined activity; seeded Bangladesh bank presets (`City Bank`, `BRAC Bank`, `Eastern Bank (EBL)`, `Dutch-Bangla Bank`, `Islami Bank`, `Mutual Trust Bank`, `UCB`, `Prime Bank`, `Standard Chartered`) under `bank`                                                                                                   |
| 2026-12-06 | Unified parent/sub-account grouping everywhere (even when a non-portfolio type has 1 account) across Money tab, Onboarding, Add/Edit Account (with `template_id` provider preset linking in Edit Account), `AccountChips`, Auto-read Settings, Activity Filters, and Crypto Convert; single portfolio accounts (`crypto_exchange`, `stock_broker`) stay 2-level (`Binance -> Coins`)                                                                                                                                                                                                    |
| 2026-12-08 | `AccountChips` flattened to a single horizontal chip row (all accounts and portfolio holdings inline as `<Account> · <Asset>`, no group or holding dropdown/expansion panels) so picking an account in transactions, transfers, recurring, loans, receivables, and SMS takes one tap                                                                                                                                                                                                                                                                                                    |
| 2026-12-08 | Accounts carry `is_liquid` (default `true` for spendable accounts, `false` for `crypto_exchange` / `stock_broker`), auto-classified by Groq via `POST /api/ai/classify-account` during Add Account (with manual `Liquid` / `Non-liquid` override and Edit Account switch); non-liquid accounts are hidden from Expense & Income pickers (kept in Transfers), and the Money tab `NetWorthCard` displays `Liquid` and `Non-liquid` totals separately                                                                                                                                      |
| 2026-12-08 | Categories can associate an explicit liquid default account (`categories.default_account_id` via Settings → `Default accounts` at `/settings/category-accounts`); when unset on Add Transaction, `resolveCategoryAccount` falls back to the parent category's mapping, then the most recently used liquid account for that category, then the most recently used liquid account among similar categories (parent/siblings/children) via `category_recent_accounts()`                                                                                                                    |
| 2026-12-08 | Added default expense category `Pets` (`paw-print`, below `Shopping`) with `Pet food`, `Vet & health`, and `Grooming & supplies` subcategories; added `move_category_parent` RPC and `PanResponder` drag-to-parent in Categories reorder mode (plus `Place` editing on subcategories); enforced `Other` / `Others` / `Other accounts` always sorting last across categories, quick-add chips, Money tab groups, budgets, and reports                                                                                                                                                    |
| 2026-12-24 | Quick Add replaced category-based account auto-selection with pure title-based account prediction (`listNoteAccountHistory` over the latest 500 live `expense`/`income` notes + `predictAccountFromNote` in `@spendy/core` combining similarity, frequency, and recency), falling back to the last used account from `quick_add_defaults()`; removed the `Default accounts` row from Settings while keeping the legacy DB column/RPC for older builds                                                                                                                                   |
| 2026-12-24 | Added per-account `accounts.low_balance_threshold_base` (defaults: Cash ৳500, bKash ৳2,000, Rapid Pass / transit cards ৳200; editable or disabled in Settings → `Low balance alerts` and Edit Account); Home shows low-balance alerts with contextual top-up CTAs (`Cash out from`, `Withdraw from`, `Recharge from`, `Add from`, `Cash in`) picking the most-used transfer source from `listTransferPairs` (falling back to highest-balance liquid account) and opening `/add?mode=transfer&from=&to=` pre-filled                                                                      |
| 2026-12-24 | Expanded SMS/notification AI parsing (`POST /api/ai/parse-sms` + `sms_imports`) with active accounts, server-side contact phone matching & redaction (`[Contact: <Name>]`, raw phone numbers never sent to Groq), open loans, pending receivables, and active recurring rules; supports 6 kinds (`expense`, `income`, `transfer`, `loan_repayment`, `loan`, `receivable_receipt`) plus `recurring_rule_id`, smart transfer peer matching, and ±15-min two-sided transfer deduplication                                                                                                  |
| 2026-12-25 | Near-complete loan repayments (within 10% of remaining balance: 90%–99.9%) support closing the loan without altering any account balance: `lent` loans prompt to close and record the shortfall as `loan_writeoff_expense` (**Loan Expense** system category `loan_expense`), while `borrowed` loans save immediately and show a toast alert with a `"Mark as Loan Income"` action (`loan_writeoff_income`, system category `loan_income`); `apply_transaction_balance()` skips both kinds and `apply_transaction_totals()` counts them in spending/income totals and budget alerts     |
| 2026-12-28 | Auto-transaction AI (`POST /api/ai/parse-sms` + `sms_imports`) upgraded to Gemini primary (`user_ai_settings.gemini_api_key` configurable in Settings, falling back to env `GEMINI_API_KEY` and Groq) with full context (`receivedAt` in Dhaka time, account sender/app aliases, loan due/split metadata, disbursement items `kind = 'disbursement'`, last 20 history items, top 12 redacted confirmed-import corrections), `ai_confidence` (`high`/`medium`/`low` gating 1-tap confirm), `ai_reason`, and in-sheet Re-analyze via `ReviewSmsSheet` mounted on Home & Activity          |
| 2026-12-28 | Quick Add (`TransactionForm` / `useTransactionEditor`) keeps its existing layout while adding a compact sub-type chip strip for new entries: Expense (`Expense`, `Lend`, `Repay loan`, `Disburse` — plus `Split bill` on Expense) and Income (`Income`, `Loan repayment`, `Receivable`, `Borrow` — plus `Disburse part of this` on Income), reusing `saveLoan`, `saveRepayment`, `recordDisbursement`, and `recordReceivableReceipt` with 25%/50%/Full quick-fill and near-complete loan close/write-off handling                                                                       |
| 2026-12-29 | Cross-currency (`BDT ↔ USD`) loan repayments & write-offs: added `transactions.loan_amount` (unsigned minor units in `loans.asset`) while keeping `transactions.amount` in `accounts.asset`; updated `upsert_repayment` (14-arg), `writeoff_loan_remaining`, and `delete_contact` so any `BDT`/`USD` account can repay any `BDT`/`USD` loan using the loan's saved `rate_to_base` or live FX rate (editable via `FxRatePill`), and loan pickers in `ReviewSmsSheet` and Quick Add display all open loans converted into the active/detected account currency without switching accounts |
