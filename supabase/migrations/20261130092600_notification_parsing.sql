-- Android app notification parsing (F51, system-design 4.7, 9).
-- Adds notification_apps with RLS + set_server_seq(), extends sms_imports with
-- source_type + notification_app_id, and updates reset_user_data().

-- ---------------------------------------------------------------------------
-- 1. notification_apps
-- ---------------------------------------------------------------------------

create table public.notification_apps (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  package_name text not null,
  app_name text not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  label text,
  enabled boolean not null default true,
  watermark_ms bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null default 0
);

create trigger notification_apps_set_server_seq
  before insert or update on public.notification_apps
  for each row execute function public.set_server_seq();

create unique index notification_apps_user_pkg_uidx
  on public.notification_apps (user_id, package_name)
  where deleted_at is null;

create index notification_apps_user_seq_idx
  on public.notification_apps (user_id, server_seq);

alter table public.notification_apps enable row level security;

create policy notification_apps_select on public.notification_apps
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy notification_apps_insert on public.notification_apps
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy notification_apps_update on public.notification_apps
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy notification_apps_delete on public.notification_apps
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Extend sms_imports for app notifications
-- ---------------------------------------------------------------------------

alter table public.sms_imports
  add column source_type text not null default 'sms'
  check (source_type in ('sms', 'notification'));

alter table public.sms_imports
  add column notification_app_id uuid references public.notification_apps(id) on delete set null;

-- ---------------------------------------------------------------------------
-- 3. Update reset_user_data() to wipe SMS, notification, and split tables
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
