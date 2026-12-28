-- Intelligent AI auto-transactions & per-user Gemini API key setting (F51, F54, F30).
-- Follows docs/system-design.md sections 4.1, 4.7, 7, and 9.

alter table public.sms_imports drop constraint if exists sms_imports_kind_check;
alter table public.sms_imports
  add constraint sms_imports_kind_check
  check (
    kind in (
      'expense',
      'income',
      'transfer',
      'loan_repayment',
      'loan',
      'receivable_receipt',
      'disbursement'
    )
  );

alter table public.sms_imports
  add column if not exists disbursement_item_id uuid references public.disbursement_items(id) on delete set null,
  add column if not exists ai_confidence text check (ai_confidence in ('high', 'medium', 'low')),
  add column if not exists ai_reason text;

create index if not exists sms_imports_user_confirmed_idx
  on public.sms_imports (user_id, received_at desc)
  where status = 'confirmed' and deleted_at is null;

create table if not exists public.user_ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  gemini_api_key text,
  updated_at timestamptz not null default now()
);

alter table public.user_ai_settings enable row level security;

create policy "user_ai_settings_select_own"
  on public.user_ai_settings for select to authenticated
  using (user_id = (select auth.uid()));

create policy "user_ai_settings_insert_own"
  on public.user_ai_settings for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "user_ai_settings_update_own"
  on public.user_ai_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "user_ai_settings_delete_own"
  on public.user_ai_settings for delete to authenticated
  using (user_id = (select auth.uid()));
