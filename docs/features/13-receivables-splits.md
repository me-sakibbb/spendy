# 13. Receivables, Disbursements & Split Costs

Release: `v2` · Status: Done

Track expected incoming money with pass-through disbursements (post-receipt, pre-disbursement, or direct income) and split shared expenses cleanly with automatic payback reminders.

## Features

### F53. Receivables `v2` · Done

Spec:

- Record expected incoming money (title, optional Contact or payer name, income category, BDT/USD currency, expected amount, optional expected date, note)
- Cash-based accounting: pending receivables do not count as Income or Net Worth until received
- Partial or full receipts with automatic pro-rata split between your net income and disbursement pool (editable per receipt)
- Due date reminders in Home Reminders

As built: Money tab (`Accounts | Receivables | Loans`, `/money?view=receivables`) adds `ReceivablesPanel` with a summary strip (`Expecting`, `To disburse`, `Pre-disbursed`), search, status filters (`Active`, `Expecting`, `To disburse`, `Settled`), and `ReceivableCard` with dual progress bars. `ReceivableFormScreen` (`/receivables/new`, `/receivables/[id]/edit`) and `ReceivableDetailScreen` (`/receivables/[id]`) support partial/full receipts via `RecordReceiptSheet` (25% / 50% / Full quick-fill + editable pro-rata allocation), soft-delete + Undo, and Home Reminders integration.

### F54. Disbursements & Pre-disbursements `v2` · Done

Spec:

- Flexible disbursement tracking: itemized by recipient (Contact or typed name) OR quick lump-sum
- Post-receipt disbursement (`disburse_hold` → `disburse_out`), pre-disbursement before receipt (`Pre-disbursed` advance netted automatically when received), and direct income with disbursement in Quick Add (`/add`) (`Pay later` or `Already paid now`)
- Optional transaction fee on outgoing non-cash payouts
- Automatic net-income adjustment if actual disbursement differs from held funds on settlement

As built: `DisbursementEditor` powers both `ReceivableFormScreen` and Quick Add Income's `"Disburse part of this"` toggle (`Pay later` or `Already paid now`). `RecordDisbursementSheet` supports payouts before or after receiving, recipient selection, and optional non-cash fees. `useNetWorth` adjusts Net Worth by `held - disbursed` (`> 0` payable, `< 0` pre-disbursed advance), and `settle_receivable_variance` reconciles any difference into net income.

### F55. Split Costs `v2` · Done

Spec:

- Split any expense in Quick Add (`/add`) equally or with custom/unequal amounts among yourself and Contacts (with inline `+ Add person`)
- Full bill leaves the account; only your share counts as Expense (Budgets, Safe-to-Spend, Reports)
- Each friend's share creates a linked Loan (`direction = 'lent'`, `split_expense_id`) with an editable payback reminder (default +7 days) surfacing in Home Reminders, Loans (`Owed to you`), and Contacts running balances
- Activity collapses split legs into one clean row linking to `/splits/[id]`

As built: Quick Add Expense (`/add`) embeds `SplitBillSection` (`Equal | Custom`, Contact chips + inline `ContactEditorSheet`, live per-person breakdown, and editable `+7 days` payback reminder). `upsert_split_expense` writes `my_share` as `expense` and each friend's share as a linked `loans` + `loan_out` row. `list_transactions` collapses split legs into one Activity row, Loans show a `Split bill` badge, and `SplitDetailScreen` (`/splits/[id]`) reuses `RepaymentSheet` for 1-tap paybacks and supports cascading delete + Undo.

## Code

| Where                                                                     | What                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `supabase/migrations/20261125201124_receivables_disbursements_splits.sql` | Tables, RLS, triggers, RPCs, updated `list_transactions`           |
| `packages/core/src/receivables.ts`, `splits.ts`, `*.test.ts`              | Pure bigint math, pro-rata & split helpers, Zod schemas            |
| `packages/app/src/features/receivables/`                                  | Panel, form, detail, receipt & payout sheets, `DisbursementEditor` |
| `packages/app/src/features/splits/`                                       | `SplitBillSection`, `SplitDetailScreen`, hooks                     |
| `apps/web/src/app/(app)/receivables/*`, `splits/[id]/page.tsx`            | Web routes                                                         |
| `apps/mobile/src/app/(app)/receivables/*`, `splits/[id].tsx`              | Android routes                                                     |

## Data

- [4.6](../system-design.md#46-recurring-loans-contacts): `receivables`, `disbursement_items`, `receivable_reminder_log`, `split_expenses`, `loans.split_expense_id`.
- [4.4 The ledger](../system-design.md#44-the-ledger): `disburse_hold` / `disburse_out` (excluded from spending/income), `transactions.receivable_id`, `transactions.disbursement_item_id`, `transactions.split_expense_id`.
- RPCs: `upsert_receivable`, `delete_receivable`, `restore_receivable`, `record_receivable_receipt`, `delete_receivable_receipt`, `restore_receivable_receipt`, `record_disbursement`, `delete_disbursement`, `restore_disbursement`, `settle_receivable_variance`, `create_direct_income_with_disbursement`, `upsert_split_expense`, `delete_split_expense`, `restore_split_expense`.

## Decisions

- 2026-11-26: Money tab upgrades to `Accounts | Receivables | Loans`; split paybacks integrate into Loans & Contacts (`Split bill` badge) so per-contact running balances stay unified.
- 2026-11-26: Receivables are cash-based (no income/net worth while pending); `held - disbursed` adjusts Net Worth as a `To disburse` payable (`> 0`) or `Pre-disbursed` advance (`< 0`).
- 2026-11-26: Partial receipts default to pro-rata split (exact `bigint` math) and are editable; variance on settlement reconciles automatically into net income.
- 2026-11-26: Split expenses support Equal and Custom modes, assign indivisible remainder poisha to the payer ("You"), and default payback reminders to +7 days.
- 2026-11-26: Disbursements are capped at each item's remaining planned amount (and the Disburse button hides once fully paid; edit the receivable plan to increase); over-disbursed variance is separated from recoverable pre-disbursement advances so it immediately reduces displayed net income and does not inflate Net Worth.
