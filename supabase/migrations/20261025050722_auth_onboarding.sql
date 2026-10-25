-- Auth + onboarding foundation (F1, F3, F4, F5 opening balance, F7 catalog).
-- Follows docs/system-design.md sections 4.1-4.3 and 7. Ledger, balances and categories
-- arrive with F8/F13.

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

-- One global sequence for every synced table; the sync cursor (system-design 6).
create sequence public.server_seq;

create function public.set_server_seq()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_seq := nextval('public.server_seq');
  return new;
end;
$$;

-- `app_role` is added to the JWT by the custom access token hook (architecture.md).
create function public.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'app_role', '') = 'admin';
$$;

-- ---------------------------------------------------------------------------
-- profiles (4.1)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 60),
  display_currency text not null default 'BDT' check (display_currency in ('BDT', 'USD')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  cloud_ai_enabled boolean not null default true,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: select own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Rows are created only by the sign-up trigger, never by clients.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Google sign-ups carry a name in their metadata; it prefills onboarding.
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(
      left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 60),
      ''
    )
  );
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Reference data (4.2): readable by signed-in users, writable by admins only
-- ---------------------------------------------------------------------------

create table public.assets (
  code text primary key check (code ~ '^[A-Z0-9]{2,10}$'),
  kind text not null check (kind in ('fiat', 'crypto')),
  scale smallint not null check (scale between 0 and 8),
  name text not null,
  binance_symbol text
);

alter table public.assets enable row level security;

create policy "assets: select" on public.assets
  for select to authenticated using (true);
create policy "assets: admin insert" on public.assets
  for insert to authenticated with check ((select public.is_admin()));
create policy "assets: admin update" on public.assets
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "assets: admin delete" on public.assets
  for delete to authenticated using ((select public.is_admin()));

-- binance_symbol is filled in when live prices land (F33).
insert into public.assets (code, kind, scale, name) values
  ('BDT', 'fiat', 2, 'Bangladeshi Taka'),
  ('USD', 'fiat', 2, 'US Dollar'),
  ('USDT', 'crypto', 6, 'Tether'),
  ('BTC', 'crypto', 8, 'Bitcoin');

create table public.asset_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  type text not null check (type in ('cash', 'mobile_wallet', 'bank', 'crypto_exchange', 'custom')),
  icon text not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  default_asset text not null references public.assets (code),
  sort_order integer not null default 0,
  active boolean not null default true
);

create index asset_templates_active_sort on public.asset_templates (sort_order) where active;

alter table public.asset_templates enable row level security;

create policy "asset_templates: select" on public.asset_templates
  for select to authenticated using (true);
create policy "asset_templates: admin insert" on public.asset_templates
  for insert to authenticated with check ((select public.is_admin()));
create policy "asset_templates: admin update" on public.asset_templates
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "asset_templates: admin delete" on public.asset_templates
  for delete to authenticated using ((select public.is_admin()));

-- Starter catalog. Icons are lucide names; colors are editable by admins (F31).
insert into public.asset_templates (name, type, icon, color, default_asset, sort_order) values
  ('Cash', 'cash', 'wallet', '#3DDC97', 'BDT', 10),
  ('bKash', 'mobile_wallet', 'smartphone', '#E2136E', 'BDT', 20),
  ('Nagad', 'mobile_wallet', 'smartphone', '#F6921E', 'BDT', 30),
  ('Rocket', 'mobile_wallet', 'smartphone', '#8C3494', 'BDT', 40),
  ('Bank account', 'bank', 'landmark', '#3B82F6', 'BDT', 50),
  ('Binance', 'crypto_exchange', 'bitcoin', '#F0B90B', 'USDT', 60);

-- ---------------------------------------------------------------------------
-- accounts (4.3)
-- ---------------------------------------------------------------------------

create table public.accounts (
  -- Clients will generate uuid v7 ids once offline sync lands (F12); the default covers web.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  template_id uuid references public.asset_templates (id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  type text not null check (type in ('cash', 'mobile_wallet', 'bank', 'crypto_exchange', 'custom')),
  asset text not null references public.assets (code),
  icon text not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  -- Minor units of `asset` (T1).
  opening_balance bigint not null default 0,
  archived_at timestamptz,
  include_in_net_worth boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index accounts_user_sort on public.accounts (user_id, sort_order) where deleted_at is null;
create index accounts_user_seq on public.accounts (user_id, server_seq);

create trigger accounts_server_seq
  before insert or update on public.accounts
  for each row execute function public.set_server_seq();

alter table public.accounts enable row level security;

create policy "accounts: select own" on public.accounts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "accounts: insert own" on public.accounts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "accounts: update own" on public.accounts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "accounts: delete own" on public.accounts
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- complete_onboarding: saves preferences and the first account in one transaction
-- ---------------------------------------------------------------------------

-- Runs as the caller, so RLS still applies. Idempotent: a repeat call is a no-op.
-- p_opening_balance is text so bigint minor units never pass through a JS number.
create function public.complete_onboarding(
  p_display_name text,
  p_theme text,
  p_display_currency text,
  p_cloud_ai_enabled boolean,
  p_template_id uuid,
  p_account_name text,
  p_opening_balance text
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

  if p_opening_balance !~ '^\d{1,18}$' then
    raise exception 'Invalid opening balance' using errcode = '22023';
  end if;

  insert into public.accounts (user_id, template_id, name, type, asset, icon, color, opening_balance)
  values (
    v_uid, v_template.id, trim(p_account_name), v_template.type, v_template.default_asset,
    v_template.icon, v_template.color, p_opening_balance::bigint
  );

  update public.profiles set
    display_name = trim(p_display_name),
    theme = p_theme,
    display_currency = p_display_currency,
    cloud_ai_enabled = p_cloud_ai_enabled,
    onboarding_completed_at = now(),
    updated_at = now()
  where id = v_uid;
end;
$$;

revoke execute on function public.complete_onboarding(text, text, text, boolean, uuid, text, text)
  from public, anon;
grant execute on function public.complete_onboarding(text, text, text, boolean, uuid, text, text)
  to authenticated;
