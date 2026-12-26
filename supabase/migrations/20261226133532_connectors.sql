-- App & device connectors (F56, docs/system-design.md 4.8, 9).
-- Adds public.connectors with RLS + set_server_seq(), extends public.sms_imports
-- with source_type = 'connector', connector_id, and connector_meta, and updates reset_user_data().

-- ---------------------------------------------------------------------------
-- 1. connectors
-- ---------------------------------------------------------------------------

create table public.connectors (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  provider text not null check (provider in ('rapid_pass')),
  display_name text not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  funding_account_id uuid references public.accounts(id) on delete set null,
  external_id text,
  config jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  last_synced_at timestamptz,
  watermark_ms bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null default 0
);

create trigger connectors_set_server_seq
  before insert or update on public.connectors
  for each row execute function public.set_server_seq();

create unique index connectors_user_provider_external_uidx
  on public.connectors (user_id, provider, external_id)
  where deleted_at is null and external_id is not null;

create index connectors_user_seq_idx
  on public.connectors (user_id, server_seq);

alter table public.connectors enable row level security;

create policy connectors_select on public.connectors
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy connectors_insert on public.connectors
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy connectors_update on public.connectors
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy connectors_delete on public.connectors
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Extend sms_imports for connector imports
-- ---------------------------------------------------------------------------

alter table public.sms_imports drop constraint if exists sms_imports_source_type_check;
alter table public.sms_imports
  add constraint sms_imports_source_type_check
  check (source_type in ('sms', 'notification', 'connector'));

alter table public.sms_imports
  add column if not exists connector_id uuid references public.connectors(id) on delete set null,
  add column if not exists connector_meta jsonb;

-- ---------------------------------------------------------------------------
-- 3. Update reset_user_data() to wipe connectors
-- ---------------------------------------------------------------------------

create or replace function public.reset_user_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  delete from public.transaction_tags where user_id = v_user_id;
  delete from public.recurring_reminder_log where user_id = v_user_id;
  delete from public.loan_reminder_log where user_id = v_user_id;
  delete from public.receivable_reminder_log where user_id = v_user_id;
  delete from public.budget_alert_log where user_id = v_user_id;
  delete from public.rollover_decisions where user_id = v_user_id;
  delete from public.report_insights where user_id = v_user_id;
  delete from public.daily_totals where user_id = v_user_id;
  delete from public.monthly_totals where user_id = v_user_id;
  delete from public.category_rules where user_id = v_user_id;
  delete from public.sms_imports where user_id = v_user_id;
  delete from public.sms_senders where user_id = v_user_id;
  delete from public.notification_apps where user_id = v_user_id;
  delete from public.connectors where user_id = v_user_id;

  delete from public.transactions where user_id = v_user_id;
  delete from public.recurring_rules where user_id = v_user_id;
  delete from public.loans where user_id = v_user_id;
  delete from public.split_expenses where user_id = v_user_id;
  delete from public.disbursement_items where user_id = v_user_id;
  delete from public.receivables where user_id = v_user_id;
  delete from public.contacts where user_id = v_user_id;

  delete from public.budgets where user_id = v_user_id;
  delete from public.tags where user_id = v_user_id;
  delete from public.account_balances where user_id = v_user_id;
  delete from public.accounts where user_id = v_user_id;

  delete from public.categories where user_id = v_user_id and parent_id is not null;
  delete from public.categories where user_id = v_user_id;
  perform public.seed_user_categories(v_user_id);
end;
$$;
