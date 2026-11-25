-- Transactional SMS parsing (F51, system-design 4.1, 4.7, 9).
-- Adds profiles.sms_parse_mode, updates complete_onboarding, creates sms_senders and
-- sms_imports with RLS + set_server_seq(), and updates reset_user_data().

-- ---------------------------------------------------------------------------
-- 1. profiles.sms_parse_mode + complete_onboarding
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column sms_parse_mode text not null default 'off'
  check (sms_parse_mode in ('ai', 'on_device', 'off'));

drop function if exists public.complete_onboarding(text, text, text, boolean, uuid, text, text);

create or replace function public.complete_onboarding(
  p_display_name text,
  p_theme text,
  p_display_currency text,
  p_cloud_ai_enabled boolean,
  p_template_id uuid,
  p_account_name text,
  p_opening_balance text,
  p_sms_parse_mode text default 'off'
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_done timestamptz;
  v_template public.asset_templates;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select onboarding_completed_at into v_done
  from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if v_done is not null then
    return;
  end if;

  select * into v_template
  from public.asset_templates where id = p_template_id and active;
  if not found then
    raise exception 'Unknown account template' using errcode = '22023';
  end if;

  perform public.create_account(
    v_template.id, p_account_name, v_template.icon, v_template.color, p_opening_balance
  );

  update public.profiles set
    display_name = trim(p_display_name),
    theme = p_theme,
    display_currency = p_display_currency,
    cloud_ai_enabled = p_cloud_ai_enabled,
    sms_parse_mode = coalesce(p_sms_parse_mode, 'off'),
    onboarding_completed_at = now(),
    updated_at = now()
  where id = v_uid;
end;
$$;

revoke execute on function public.complete_onboarding(text, text, text, boolean, uuid, text, text, text)
  from public, anon;
grant execute on function public.complete_onboarding(text, text, text, boolean, uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. sms_senders
-- ---------------------------------------------------------------------------

create table public.sms_senders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_address text not null,
  normalized_address text not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  label text,
  enabled boolean not null default true,
  watermark_ms bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null default 0
);

create trigger sms_senders_set_server_seq
  before insert or update on public.sms_senders
  for each row execute function public.set_server_seq();

create unique index sms_senders_user_norm_uidx
  on public.sms_senders (user_id, normalized_address)
  where deleted_at is null;

create index sms_senders_user_seq_idx
  on public.sms_senders (user_id, server_seq);

alter table public.sms_senders enable row level security;

create policy sms_senders_select on public.sms_senders
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy sms_senders_insert on public.sms_senders
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy sms_senders_update on public.sms_senders
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy sms_senders_delete on public.sms_senders
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. sms_imports
-- ---------------------------------------------------------------------------

create table public.sms_imports (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_id uuid references public.sms_senders(id) on delete set null,
  sender_address text not null,
  sms_hash text not null,
  android_sms_id text,
  received_at timestamptz not null,
  raw_body text,
  status text not null check (status in ('pending', 'confirmed', 'dismissed', 'ignored')),
  kind text check (kind in ('expense', 'income', 'transfer')),
  transfer_direction text check (transfer_direction in ('out', 'in')),
  account_id uuid references public.accounts(id) on delete set null,
  peer_account_id uuid references public.accounts(id) on delete set null,
  asset text,
  amount bigint,
  fee bigint not null default 0,
  title text,
  category_id uuid references public.categories(id) on delete set null,
  parse_method text not null default 'none' check (parse_method in ('ai', 'regex', 'none')),
  transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null default 0
);

create trigger sms_imports_set_server_seq
  before insert or update on public.sms_imports
  for each row execute function public.set_server_seq();

create unique index sms_imports_user_hash_uidx
  on public.sms_imports (user_id, sms_hash);

create index sms_imports_user_pending_idx
  on public.sms_imports (user_id, status, received_at desc)
  where deleted_at is null;

alter table public.sms_imports enable row level security;

create policy sms_imports_select on public.sms_imports
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy sms_imports_insert on public.sms_imports
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy sms_imports_update on public.sms_imports
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy sms_imports_delete on public.sms_imports
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Update reset_user_data() to wipe SMS tables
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

  -- Child / derived tables first to respect foreign keys cleanly.
  delete from public.transaction_tags where user_id = v_user_id;
  delete from public.recurring_reminder_log where user_id = v_user_id;
  delete from public.loan_reminder_log where user_id = v_user_id;
  delete from public.budget_alert_log where user_id = v_user_id;
  delete from public.rollover_decisions where user_id = v_user_id;
  delete from public.report_insights where user_id = v_user_id;
  delete from public.daily_totals where user_id = v_user_id;
  delete from public.monthly_totals where user_id = v_user_id;
  delete from public.category_rules where user_id = v_user_id;
  delete from public.sms_imports where user_id = v_user_id;
  delete from public.sms_senders where user_id = v_user_id;

  -- Ledger, recurring rules and loans.
  delete from public.transactions where user_id = v_user_id;
  delete from public.recurring_rules where user_id = v_user_id;
  delete from public.loans where user_id = v_user_id;
  delete from public.contacts where user_id = v_user_id;

  -- Budgets, tags, balances and accounts.
  delete from public.budgets where user_id = v_user_id;
  delete from public.tags where user_id = v_user_id;
  delete from public.account_balances where user_id = v_user_id;
  delete from public.accounts where user_id = v_user_id;

  -- Categories (subcategories before parents), then re-seed defaults.
  delete from public.categories where user_id = v_user_id and parent_id is not null;
  delete from public.categories where user_id = v_user_id;
  perform public.seed_user_categories(v_user_id);
end;
$$;
