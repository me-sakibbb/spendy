# Spendy: Features

**Goal:** Make logging income and spending effortless so overspending stops. The app always
answers "what can I still spend today?"
**Stack:** Next.js (web) + Expo (Android) + Supabase + Vercel, in a monorepo with shared types,
validation and business logic ([architecture.md](../architecture.md)).
**Currency:** BDT base currency. Live USD/BDT rate by default, with manual override.
**Release tags:** `MVP` (weeks 1-3) · `v1.1` (week 4) · `v2` (after launch)

One file per section. Each holds the spec, status, what was built ("As built"), the data and code
it touches, decisions and open questions. Start any feature work from its file (or run the
`implement-feature` skill). New sections copy [\_template.md](_template.md).

## Status

Status values: **Done**, **Partial** (some of the spec is built; the file says what's missing),
**Not started**. Update this table when a feature's status changes.

| Section                                              | Feature                                                                                | Release | Status      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- | ------- | ----------- |
| [1. Auth and Security](01-auth.md)                   | F1 Email authentication                                                                | MVP     | Done        |
|                                                      | F2 App lock                                                                            | MVP     | Not started |
|                                                      | F3 Per-user data isolation                                                             | MVP     | Done        |
| [2. Asset Sources](02-accounts.md)                   | F4 Account types and multiple accounts                                                 | MVP     | Done        |
|                                                      | F5 Balance management                                                                  | MVP     | Done        |
|                                                      | F6 Net worth dashboard                                                                 | MVP     | Partial     |
|                                                      | F7 Admin-managed asset source templates                                                | MVP     | Partial     |
| [3. Transactions](03-transactions.md)                | F8 Quick add transaction                                                               | MVP     | Done        |
|                                                      | F9 Edit, delete, search and filter                                                     | MVP     | Done        |
|                                                      | F10 Recurring transactions                                                             | MVP     | Done        |
|                                                      | F11 Natural-language quick add                                                         | MVP     | Not started |
|                                                      | F12 Offline-first logging and sync                                                     | MVP     | Not started |
| [4. Categories](04-categories.md)                    | F13 Default category set                                                               | MVP     | Done        |
|                                                      | F14 Custom categories and subcategories                                                | MVP     | Done        |
|                                                      | F15 Auto-categorization                                                                | MVP     | Done        |
| [5. Transfers](05-transfers.md)                      | F16 Transfers between accounts                                                         | MVP     | Done        |
|                                                      | F17 Transfer fees                                                                      | MVP     | Done        |
| [6. Budgets](06-budgets.md)                          | F18 Monthly budgets                                                                    | MVP     | Done        |
|                                                      | F19 Daily safe-to-spend                                                                | MVP     | Done        |
|                                                      | F20 Budget alerts and daily summary                                                    | MVP     | Partial     |
|                                                      | F21 Rollover prompt                                                                    | MVP     | Done        |
|                                                      | F22 Budget suggestions                                                                 | MVP     | Done        |
| [7. Reports](07-reports.md)                          | F23 Monthly summary ⭐                                                                 | MVP     | Done        |
|                                                      | F24 Category breakdown ⭐                                                              | MVP     | Done        |
|                                                      | F25 Budget vs actual ⭐                                                                | MVP     | Done        |
|                                                      | F26 Cash flow ⭐                                                                       | MVP     | Done        |
| [8. Loans](08-loans.md)                              | F27 Contacts                                                                           | MVP     | Done        |
|                                                      | F28 Loan records                                                                       | MVP     | Done        |
|                                                      | F29 Repayments, due dates and reminders                                                | MVP     | Partial     |
| [9. Settings](09-settings.md)                        | F30 App settings and data export                                                       | MVP     | Done        |
| [10. Admin Panel](10-admin.md)                       | F31 Catalog management                                                                 | MVP     | Done        |
|                                                      | F32 User and role management                                                           | MVP     | Done        |
| [11. v1.1](11-v1.1.md)                               | F33 Crypto holdings with live prices                                                   | MVP\*   | Done        |
|                                                      | F34 Crypto cost basis and profit/loss                                                  | MVP\*   | Done        |
|                                                      | F35 Live FX rate with override                                                         | v1.1    | Done        |
|                                                      | F36 Crypto conversions                                                                 | MVP\*   | Done        |
|                                                      | F37-F43 Receipts, insights, goals, extended reports, PDF/Excel, loan sharing, interest | v1.1    | Not started |
| [12. v2](12-v2.md)                                   | F44-F50, F52                                                                           | v2      | Not started |
|                                                      | F51 SMS parsing                                                                        | v2      | Done        |
| [13. Receivables & Splits](13-receivables-splits.md) | F53 Receivables                                                                        | v2      | Done        |
|                                                      | F54 Disbursements & Pre-disbursements                                                  | v2      | Done        |
|                                                      | F55 Split Costs                                                                        | v2      | Done        |
| [14. Connectors](14-connectors.md)                   | F56 Connectors (Rapid Pass & extensible integrations)                                  | v2      | Done        |

\* Moved into the MVP (architecture.md, "Crypto").

Shared gaps that block several features: **push delivery** (F10, F20, F21, F29) and the **sync
engine** (F12, which changes how every Android write works).

## Core 5 (the heart of v1)

1. Fast income/expense logging: **F8, F11**
2. Asset accounts, balances and transfers with fees: **F4, F16, F17**
3. Auto-categorization with default categories: **F13, F15**
4. Budgets with daily safe-to-spend: **F18, F19**
5. Monthly summary report with insights: **F23**

## Build order

Original plan (steps 1-4 are mostly done):

1. F1, F3, F4, F5, F8, F12 (auth, security, accounts, transactions and offline sync)
2. F13-F17 (categories, transfers, fees)
3. F18-F22 (budgets)
4. F23-F26 (reports)
5. F27-F29, F30 (loans, settings)
6. F31-F32 (admin panel)
7. F2, F6, F7, F9, F10, F11 (remaining MVP polish)
8. v1.1 (F33-F43), then v2 (F44-F52)

## Technical requirements (not features)

| ID  | Requirement                                                                                   |
| --- | --------------------------------------------------------------------------------------------- |
| T1  | Store money as integers (poisha) or exact decimals, never floats; higher precision for crypto |
| T2  | Offline sync design: UUIDs, queue, soft deletes, last-write-wins (see F12)                    |
| T3  | RLS on every table; rate-limit AI endpoints; AI keys kept server-side only                    |
| T4  | Monorepo with shared types, validation and business logic across web and mobile               |
| T5  | Live prices cached (Binance public API, free FX API)                                          |
| T6  | Push notifications on mobile; scheduled jobs via Supabase cron or Vercel cron                 |
| T7  | Send minimum necessary data to cloud AI; user can disable it (F30)                            |

## AI split

- **On-device (small, low-risk):** simple categorization from learned corrections, amount/date
  parsing, duplicate detection
- **Cloud:** complex natural-language logging, receipt scanning, insights, budget suggestions,
  chat assistant, forecasts

## Risks and assumptions

- One month solo is tight; v1.1 is split out so the MVP ships first.
- SMS reading (F51) depends on Google Play approval, hence v2 with a paste-in fallback.
- Crypto P&L (F34) starts with simple average cost; more complex methods later.
- Loans move account balances (lend = account down, borrow = account up) but are balanced by a
  receivable/payable, so net worth is unaffected and they never count as income or spending.
- Interest on loans (F43), if used, is the only part that counts as income or expense.
