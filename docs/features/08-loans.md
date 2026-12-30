# 8. Loans (Borrow / Lend)

Release: `MVP` · Status: Partial (F27, F28 done; F29 partial — push delivery deferred to F20)

Money lent to or borrowed from people. Loans move account balances but never change net worth and
never count as income or spending.

## Features

### F27. Contacts `MVP` · Done

Spec:

- Add manually or import from phone contacts
- Per-contact running balance (who owes whom)

As built: manual add/edit/soft-delete (blocked while the contact has open loans, with Undo toast
for settled/empty contacts) at `/contacts` and `/contacts/[id]`, opened from Settings or Loans,
plus inline contact creation inside the shared searchable `ContactPickerSheet` drawer (used by
loans, bill splits, receivables, disbursements, and SMS review). Android uses the Expo SDK 58
`expo-contacts` class-based API (`Contact.getAllDetails`) via `PlatformServices.readPhoneContacts`
and `hasPhoneContactsPermission` to support both multi-select import and direct pick-and-save
inside `ContactPickerSheet` (deduplicated by normalized phone number or case-insensitive name).
Per-contact running balance is computed in BDT at today's FX rate.

### F28. Loan records `MVP` · Done

Spec:

- Record lent or borrowed amounts per contact, with notes and date
- Separate entry per loan
- Each loan is linked to an account: lending **decreases** that account's balance, borrowing **increases** it
- The loan is tracked as a receivable (owed to you) or payable (you owe), so **net worth does not change**
- Loans are never counted as income or spending in reports

As built: Money tab places the `Accounts | Loans` switch (`/money?view=loans`) directly below the
Net Worth hero card (which already shows the Accounts · Owed to you · You owe breakdown). The Loans
panel puts a top action bar (`Record loan` + `Contacts`), real-time search (person, note, account),
filter chips with counts (`Open`, `Owed to you`, `You owe`, `Settled`), an overdue callout when
relevant, and a compact `Loans | By person` toggle. Supports BDT and USD accounts; everything on a
loan is editable (flipping direction flips repayments too), and deleting a loan cascades
soft-delete to all its repayments with an Undo toast. Activity rows link straight to `/loans/[id]`.

### F29. Repayments, due dates and reminders `MVP` · Partial

Spec:

- Partial repayments with remaining balance
- Each repayment is linked to an account: repayment received **increases** the account, repayment made **decreases** it
- Repayments reduce the receivable/payable, so net worth stays unchanged
- Due dates with push reminders
- Loan status: open, partially paid, settled

As built: partial, full and overpayments (25% / 50% / Full quick-fill chips) in either the loan's currency or cross-currency (`BDT ↔ USD`, defaulting to the loan's saved FX rate or live rate, editable via `FxRatePill`) via `RepaymentSheet`, with a single `Record payment` button on `LoanDetailScreen`, plus edit and soft-delete + Undo per repayment. On `ContactDetailScreen` (reached from By person mode), a single `Record payment` button opens `ContactRepaymentSheet` to apply a partial or full payment oldest-first (FIFO) across open loans in one direction and currency (with direction/currency toggles when mixed, and any BDT/USD account selectable). Loan pickers in `ReviewSmsSheet` and Quick Add display all open loans converted into the active/detected account currency without switching accounts.
Status (`open`, `partial`, `settled`) and progress ring are derived from repayments; overpayments
mark `settled` with 0 remaining and show an overpaid badge. Due dates show in-app `overdue`,
`due today` and `due soon` badges; `loan_reminder_log` is ready in SQL.

Missing: push notification delivery and scheduled reminder job (deferred to push delivery with F20).

## Data

- [4.6](../system-design.md#46-recurring-loans-contacts): `contacts`, `loans`, `loan_reminder_log`.
  Outstanding = `max(0, principal − repayments)`; status is derived, never stored.
- [4.4 The ledger](../system-design.md#44-the-ledger): kinds `loan_out` / `loan_in` and
  `repay_in` / `repay_out` (excluded from spending/income); `transactions.loan_id` added.
- RPCs: `upsert_contact`, `import_contacts`, `delete_contact`, `restore_contact`, `upsert_loan`,
  `delete_loan`, `restore_loan`, `upsert_repayment`, `delete_repayment`, `restore_repayment`.
- Net worth adds outstanding lent − outstanding borrowed
  ([5. Core calculations](../system-design.md#5-core-calculations-packagescore)).
- Job: loan due reminders, every 15 min ([8](../system-design.md#8-background-jobs-pg_cron--edge-functions)); needs push (F20).

## Code

| Where                                                                   | What                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `supabase/migrations/20261122100000_loans_contacts.sql`                 | Tables, RLS, triggers, `loan_id`, RPCs                        |
| `supabase/migrations/20261225001339_loan_close_writeoff.sql`            | Loan write-off kinds, categories, RPCs                        |
| `supabase/migrations/20261229061315_cross_currency_loan_repayments.sql` | `transactions.loan_amount`, cross-currency `upsert_repayment` |
| `packages/core/src/loans.ts`, `loans.test.ts`                           | Derived status, due state, net worth math, Zod                |
| `packages/app/src/features/contacts/`                                   | Contacts directory, detail, editor & phone import             |
| `packages/app/src/features/loans/`                                      | Money Loans panel, add/edit loan, detail & repay              |
| `packages/app/src/features/accounts/`                                   | `Accounts \| Loans` switch & Net Worth breakdown              |
| `apps/mobile/src/lib/contacts.ts`                                       | Android `expo-contacts` address-book reader                   |

Routes: `/money?view=loans`, `/loans/new`, `/loans/[id]`, `/loans/[id]/edit`, `/contacts`,
`/contacts/[id]`.

## Decisions

- Loans live on the Money tab behind an `Accounts | Loans` switch (`/money?view=loans`); contacts open from Settings (architecture.md, Tabs; 2026-11-22).
- Phone contact import is Android only (architecture.md): imports name + phone via a searchable multi-select sheet, deduplicated by normalized phone number or exact name (2026-11-22).
- 2026-11-22: USD loans are allowed. Repayments must use an account in the loan's currency; outstanding USD loans are valued at today's FX rate in Net Worth.
- 2026-11-22: Overpayments are allowed. When repaid ≥ principal, the loan is marked `settled` with 0 remaining (and shows an overpaid badge); the excess is not tracked as a reverse debt.
- 2026-11-22: Everything on a loan can be edited (direction flips existing repayments; changing currency requires deleting existing repayments first). Deleting a loan soft-deletes the loan and all its repayments together with an Undo toast.
- 2026-11-22: Deleting a contact is blocked while they have open/partial loans; contacts with only settled or no loans can be soft-deleted while keeping historical loans readable.
- 2026-11-22: Due date reminders store `due_at`, show due-soon/overdue states in-app, and prepare `loan_reminder_log` in SQL (mirroring F20); push delivery is built later with F20.
- 2026-11-22: Home screen surfaces overdue and upcoming (30-day window) loan collection and payment dates in the Reminders section right below Quick Log.
- 2026-11-22: Activity list rows and TransactionDetailsSheet include the loan's contact name (e.g. "Lent to …", "Borrowed from …", "Repayment from …", "Repaid …" and a "Person" detail row).
- 2026-11-23: Outgoing non-cash loan entries (lending `loan_out` and repayments paid `repay_out`) offer an optional transaction fee defaulting to 0 (hidden/zeroed for Cash or incoming directions), written as a linked `fee` row under Fees & Charges (`group_id` + `loan_id`) without affecting loan principal or remaining balance.
- 2026-11-23: Loans always offer a "None (no account)" option alongside accounts for pre-existing/past loans already reflected in balances (no account balance change, no principal ledger row, no fee); when None is selected, a `BDT | USD` currency switch (default BDT) sets `loans.asset`. Repayments still pick an account matching the loan's currency.
- 2026-12-24: Single `Record payment` button replaces the separate `Record repayment` + `Settle` buttons on `LoanDetailScreen` (the sheet's `Full` preset handles one-tap settlement).
- 2026-12-24: `ContactDetailScreen` (`/contacts/[id]`, reached from By person mode) includes a `Record payment` button for open loans that opens `ContactRepaymentSheet`, applying partial or full payments oldest-first (FIFO) across open loans in one direction and currency (with direction/currency toggles when mixed, and any outgoing transaction fee applied once to the first leg).
- 2026-12-25: Near-complete repayments (within 10% of remaining balance: 90%–99.9%) trigger close/forgive handling across `RepaymentSheet`, `ContactRepaymentSheet`, and `ReviewSmsSheet`: on a `lent` loan, saving prompts whether to close the loan and record the shortfall as **Loan Expense** (`loan_writeoff_expense`) or keep it open; on a `borrowed` loan, saving proceeds immediately and shows a toast alert with a `"Mark as Loan Income"` action (`loan_writeoff_income`). Write-off rows count in spending/income totals and budget alerts without altering any account balance.
- 2026-12-24: Migrated `apps/mobile/src/lib/contacts.ts` to the Expo SDK 58 `expo-contacts` class-based API (`Contact.getAllDetails`, `getPermissionsAsync`, `requestPermissionsAsync`) since legacy `getContactsAsync` on the root import throws at runtime. Replaced all horizontal contact chip lists (splits, receivables, disbursements, SMS review) with the shared searchable vertical `ContactPickerSheet` drawer (single & multiple modes, inline `+ New`, and direct Android phone-contact selection with save-on-pick).
- 2026-12-29: Added cross-currency (`BDT ↔ USD`) loan repayments everywhere (`ReviewSmsSheet`, Quick Add, `RepaymentSheet`, `ContactRepaymentSheet`) via `transactions.loan_amount` (unsigned minor units in `loans.asset`). Repayments always debit/credit the chosen/detected account in its own currency (`transactions.amount`), credit the loan by the FX-converted `loan_amount` (using the loan's saved `rate_to_base` or live FX rate, editable via `FxRatePill`), and loan pickers in `ReviewSmsSheet` and Quick Add display open loans converted into the active/detected account currency without switching accounts.

## Open questions

None.
