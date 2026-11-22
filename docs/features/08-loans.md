# 8. Loans (Borrow / Lend)

Release: `MVP` · Status: Not started

Money lent to or borrowed from people. Loans move account balances but never change net worth and
never count as income or spending.

## Features

### F27. Contacts `MVP` · Not started

Spec:

- Add manually or import from phone contacts
- Per-contact running balance (who owes whom)

Planned: phone import is Android only; web adds contacts manually (architecture.md). Contacts open
from Settings; loans join the Money tab.

### F28. Loan records `MVP` · Not started

Spec:

- Record lent or borrowed amounts per contact, with notes and date
- Separate entry per loan
- Each loan is linked to an account: lending **decreases** that account's balance, borrowing **increases** it
- The loan is tracked as a receivable (owed to you) or payable (you owe), so **net worth does not change**
- Loans are never counted as income or spending in reports

### F29. Repayments, due dates and reminders `MVP` · Not started

Spec:

- Partial repayments with remaining balance
- Each repayment is linked to an account: repayment received **increases** the account, repayment made **decreases** it
- Repayments reduce the receivable/payable, so net worth stays unchanged
- Due dates with push reminders
- Loan status: open, partially paid, settled

## Data

- [4.6](../system-design.md#46-recurring-loans-contacts): `contacts`, `loans`. Outstanding =
  principal − repayments; status is derived, never stored.
- [4.4 The ledger](../system-design.md#44-the-ledger): kinds `loan_out` / `loan_in` and
  `repay_in` / `repay_out` (excluded from spending/income); `transactions.loan_id` is added by
  this feature.
- Net worth adds outstanding lent − outstanding borrowed
  ([5. Core calculations](../system-design.md#5-core-calculations-packagescore)); F6 then
  becomes Done ([02-accounts.md](02-accounts.md)).
- Job: loan due reminders, every 15 min ([8](../system-design.md#8-background-jobs-pg_cron--edge-functions)); needs push (F20).

## Code

Not built. Expected: `packages/core/src/loans.ts`, `packages/app/src/features/loans/` and
`contacts/`, a `*_loans_contacts.sql` migration, and `Ledger` methods for loans and repayments.

## Decisions

- Loans live on the Money tab; contacts open from Settings (architecture.md, Tabs).
- Phone contact import is Android only (architecture.md).

## Open questions

- Loans in USD accounts: allowed, and is the repayment always in the loan's asset?
- Can a repayment exceed the outstanding amount (overpayment), or is it capped?
- Edit/delete rules: editing a loan with repayments, deleting a contact with open loans.
- Reminders need push delivery (not built; see F20). Build it here, or ship reminders later?
- Which phone contact fields to import (name, phone), and is re-import/dedupe needed?
