-- Expanded SMS/notification AI import kinds & entity links (F51, F28, F29, F53, F10).
-- Follows docs/system-design.md sections 4.7 and 9.
-- Allows sms_imports to classify transfers (with peer account), loan repayments, new loans,
-- receivable receipts, and recurring bill/income confirmations.

alter table public.sms_imports drop constraint if exists sms_imports_kind_check;
alter table public.sms_imports
  add constraint sms_imports_kind_check
  check (
    kind in ('expense', 'income', 'transfer', 'loan_repayment', 'loan', 'receivable_receipt')
  );

alter table public.sms_imports
  add column if not exists loan_id uuid references public.loans(id) on delete set null,
  add column if not exists contact_id uuid references public.contacts(id) on delete set null,
  add column if not exists loan_direction text check (loan_direction in ('lent', 'borrowed')),
  add column if not exists receivable_id uuid references public.receivables(id) on delete set null,
  add column if not exists recurring_rule_id uuid references public.recurring_rules(id) on delete set null;
