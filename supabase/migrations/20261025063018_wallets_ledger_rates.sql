-- Asset sources / wallets (F4, F5 reconcile, F6 net worth, F7 catalog picker).
-- Follows docs/system-design.md sections 3, 4.2-4.4, 7 and 8. Adds the ledger core
-- (transactions + cached account_balances), FX and crypto price caches, and their refresh jobs.
-- Ledger columns owned by later features (category_id, merchant, loan_id, recurring_rule_id,
-- realized_pnl_base) arrive with those features, together with their foreign keys.

-- ---------------------------------------------------------------------------
-- Rates (4.2): readable by signed-in users, written only by the refresh-rates Edge Function
-- (service role bypasses RLS, so there are no write policies)
-- ---------------------------------------------------------------------------

-- Latest rate per pair only; ledger rows keep the rate they were written with.
create table public.fx_rates (
  base text not null,
  quote text not null,
  rate numeric(30, 12) not null check (rate > 0),
  source text not null,
  fetched_at timestamptz not null default now(),
  primary key (base, quote)
);

alter table public.fx_rates enable row level security;

create policy "fx_rates: select" on public.fx_rates
  for select to authenticated using (true);

create table public.crypto_prices (
  symbol text primary key,
  price_usdt numeric(30, 12) not null check (price_usdt > 0),
  fetched_at timestamptz not null default now()
);

alter table public.crypto_prices enable row level security;

create policy "crypto_prices: select" on public.crypto_prices
  for select to authenticated using (true);

update public.assets set binance_symbol = 'BTCUSDT' where code = 'BTC';

-- BDT per one major unit of `p_asset`, or null when no rate is cached yet.
-- USDT is treated as 1 USD (decision 2026-10-25); other coins go through their USDT price.
create function public.base_rate(p_asset text)
returns numeric
language sql
stable
set search_path = ''
as $$
  with usd as (
    select rate from public.fx_rates where base = 'USD' and quote = 'BDT'
  )
  select case
    when p_asset = 'BDT' then 1::numeric
    when p_asset in ('USD', 'USDT') then (select rate from usd)
    else (
      select p.price_usdt * (select rate from usd)
      from public.assets a
      join public.crypto_prices p on p.symbol = a.binance_symbol
      where a.code = p_asset
    )
  end;
$$;

-- Minor units of `p_asset` -> BDT poisha at the latest rate, rounded half away from zero.
-- Null when no rate is cached yet.
create function public.to_base(p_amount bigint, p_asset text)
returns bigint
language sql
stable
set search_path = ''
as $$
  select round(
    p_amount * public.base_rate(p_asset) * power(10::numeric, 2 - a.scale)
  )::bigint
  from public.assets a
  where a.code = p_asset;
$$;

revoke execute on function public.base_rate(text) from public, anon;
revoke execute on function public.to_base(bigint, text) from public, anon;
grant execute on function public.base_rate(text) to authenticated;
grant execute on function public.to_base(bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- accounts: opening balance, type and asset are fixed after creation (F5)
-- ---------------------------------------------------------------------------

create function public.guard_account_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.type is distinct from old.type
    or new.asset is distinct from old.asset
    or new.opening_balance is distinct from old.opening_balance then
    raise exception 'Account type, currency and opening balance cannot change; reconcile instead'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger accounts_guard_update
  before update on public.accounts
  for each row execute function public.guard_account_update();

create index accounts_user_archived on public.accounts (user_id, archived_at) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- account_balances (4.3): cached balance per account and asset, maintained by triggers only
-- ---------------------------------------------------------------------------

create table public.account_balances (
  account_id uuid not null references public.accounts (id) on delete cascade,
  asset text not null references public.assets (code),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Minor units of `asset` (T1).
  balance bigint not null default 0,
  -- Average-cost basis in BDT poisha (F34).
  cost_base bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (account_id, asset)
);

create index account_balances_user on public.account_balances (user_id);

alter table public.account_balances enable row level security;

create policy "account_balances: select own" on public.account_balances
  for select to authenticated using (user_id = (select auth.uid()));

-- Adds `p_delta` to one cached balance, creating the row on first use.
create function public.bump_account_balance(
  p_account_id uuid,
  p_asset text,
  p_user_id uuid,
  p_delta bigint
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.account_balances as b (account_id, asset, user_id, balance)
  values (p_account_id, p_asset, p_user_id, p_delta)
  on conflict (account_id, asset) do update
    set balance = b.balance + excluded.balance, updated_at = now();
$$;

revoke execute on function public.bump_account_balance(uuid, text, uuid, bigint)
  from public, anon, authenticated;

-- The opening balance seeds the cache; the ledger moves it from there.
create function public.seed_account_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bump_account_balance(new.id, new.asset, new.user_id, new.opening_balance);
  return null;
end;
$$;

revoke execute on function public.seed_account_balance() from public, anon, authenticated;

create trigger accounts_seed_balance
  after insert on public.accounts
  for each row execute function public.seed_account_balance();

-- Accounts created by onboarding before this migration.
insert into public.account_balances (account_id, asset, user_id, balance)
select id, asset, user_id, opening_balance from public.accounts
on conflict (account_id, asset) do nothing;

-- ---------------------------------------------------------------------------
-- transactions (4.4): the ledger. One row per effect on one account and asset.
-- ---------------------------------------------------------------------------

create table public.transactions (
  -- Clients will generate uuid v7 ids once offline sync lands (F12); the default covers web.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  asset text not null references public.assets (code),
  kind text not null check (kind in (
    'expense', 'income', 'fee', 'transfer_out', 'transfer_in', 'adjustment',
    'loan_out', 'loan_in', 'repay_in', 'repay_out', 'trade_out', 'trade_in',
    'interest_income', 'interest_expense'
  )),
  -- Signed minor units of `asset`: positive increases the account.
  amount bigint not null,
  -- Signed BDT poisha at transaction time.
  base_amount bigint not null,
  -- BDT per major unit used for base_amount; null for BDT.
  rate_to_base numeric(30, 12),
  occurred_at timestamptz not null default now(),
  note text check (char_length(note) <= 500),
  group_id uuid,
  source text not null default 'manual'
    check (source in ('manual', 'nl', 'voice', 'receipt', 'recurring', 'sms')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index transactions_user_occurred on public.transactions (user_id, occurred_at desc)
  where deleted_at is null;
create index transactions_user_seq on public.transactions (user_id, server_seq);
create index transactions_account_occurred on public.transactions (account_id, occurred_at desc)
  where deleted_at is null;

create trigger transactions_server_seq
  before insert or update on public.transactions
  for each row execute function public.set_server_seq();

alter table public.transactions enable row level security;

create policy "transactions: select own" on public.transactions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "transactions: insert own" on public.transactions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "transactions: update own" on public.transactions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "transactions: delete own" on public.transactions
  for delete to authenticated using (user_id = (select auth.uid()));

-- A row must belong to one of its owner's accounts, in that account's asset. Crypto exchange
-- accounts may also hold other crypto assets (F33). New rows can't go to archived accounts.
create function public.check_transaction_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts;
  v_asset_kind text;
begin
  select * into v_account from public.accounts
  where id = new.account_id and user_id = new.user_id and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  if new.asset <> v_account.asset then
    select kind into v_asset_kind from public.assets where code = new.asset;
    if v_account.type <> 'crypto_exchange' or v_asset_kind <> 'crypto' then
      raise exception 'Amount must be in the account''s currency' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' and v_account.archived_at is not null then
    raise exception 'Account is archived' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_transaction_account() from public, anon, authenticated;

create trigger transactions_check_account
  before insert or update on public.transactions
  for each row execute function public.check_transaction_account();

-- Keeps account_balances equal to opening balance + live ledger rows (insert, update,
-- soft delete, restore, hard delete). A soft-deleted row contributes nothing.
create function public.apply_transaction_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.deleted_at is null then
    perform public.bump_account_balance(old.account_id, old.asset, old.user_id, -old.amount);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.deleted_at is null then
    perform public.bump_account_balance(new.account_id, new.asset, new.user_id, new.amount);
  end if;
  return null;
end;
$$;

revoke execute on function public.apply_transaction_balance() from public, anon, authenticated;

create trigger transactions_apply_balance
  after insert or update or delete on public.transactions
  for each row execute function public.apply_transaction_balance();

-- ---------------------------------------------------------------------------
-- Account RPCs. Run as the caller, so RLS still applies. Money is passed as text so bigint
-- minor units never pass through a JS number.
-- ---------------------------------------------------------------------------

-- From a catalog template (type and asset come from it) or custom (cash, mobile wallet, bank or
-- custom in BDT/USD). New accounts go to the end of the list.
create function public.create_account(
  p_template_id uuid,
  p_name text,
  p_icon text,
  p_color text,
  p_opening_balance text,
  p_type text default null,
  p_asset text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_template public.asset_templates;
  v_type text := p_type;
  v_asset text := p_asset;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_template_id is not null then
    select * into v_template
    from public.asset_templates where id = p_template_id and active;
    if not found then
      raise exception 'Unknown account template' using errcode = '22023';
    end if;
    v_type := v_template.type;
    v_asset := v_template.default_asset;
  elsif v_type is null or v_type not in ('cash', 'mobile_wallet', 'bank', 'custom')
    or v_asset is null or v_asset not in ('BDT', 'USD') then
    raise exception 'Invalid custom account' using errcode = '22023';
  end if;

  if p_opening_balance !~ '^\d{1,18}$' then
    raise exception 'Invalid opening balance' using errcode = '22023';
  end if;

  if coalesce(trim(p_icon), '') = '' then
    raise exception 'Invalid icon' using errcode = '22023';
  end if;

  insert into public.accounts (
    user_id, template_id, name, type, asset, icon, color, opening_balance, sort_order
  )
  values (
    v_uid, p_template_id, trim(p_name), v_type, v_asset, p_icon, p_color,
    p_opening_balance::bigint,
    (select coalesce(max(sort_order), 0) + 10 from public.accounts
     where user_id = v_uid and deleted_at is null)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.create_account(uuid, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_account(uuid, text, text, text, text, text, text)
  to authenticated;

-- Onboarding now creates its first account through create_account (same validation).
create or replace function public.complete_onboarding(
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

  perform public.create_account(
    v_template.id, p_account_name, v_template.icon, v_template.color, p_opening_balance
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

-- Reconcile (F5): writes one adjustment so the balance matches what the user actually has.
-- A matching balance is a no-op. base_amount uses the latest cached rate.
create function public.reconcile_account(
  p_account_id uuid,
  p_actual_balance text,
  p_note text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_balance bigint;
  v_delta bigint;
  v_rate numeric;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_actual_balance !~ '^\d{1,18}$' then
    raise exception 'Invalid balance' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null
  for update;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.archived_at is not null then
    raise exception 'Account is archived' using errcode = '22023';
  end if;

  select balance into v_balance from public.account_balances
  where account_id = p_account_id and asset = v_account.asset;
  v_delta := p_actual_balance::bigint - coalesce(v_balance, 0);
  if v_delta = 0 then
    return;
  end if;

  v_rate := public.base_rate(v_account.asset);
  if v_rate is null then
    raise exception 'Exchange rate not available yet' using errcode = '55000';
  end if;

  insert into public.transactions (
    user_id, account_id, asset, kind, amount, base_amount, rate_to_base, note
  )
  values (
    v_uid, v_account.id, v_account.asset, 'adjustment', v_delta,
    public.to_base(v_delta, v_account.asset),
    case when v_account.asset = 'BDT' then null else v_rate end,
    nullif(trim(p_note), '')
  );
end;
$$;

revoke execute on function public.reconcile_account(uuid, text, text) from public, anon;
grant execute on function public.reconcile_account(uuid, text, text) to authenticated;

-- Display order (F4): ids in their new order. Ids the caller doesn't own are ignored.
create function public.reorder_accounts(p_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.accounts a
  set sort_order = x.position * 10, updated_at = now()
  from unnest(p_ids) with ordinality as x (id, position)
  where a.id = x.id and a.user_id = (select auth.uid());
$$;

revoke execute on function public.reorder_accounts(uuid[]) from public, anon;
grant execute on function public.reorder_accounts(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Refresh jobs (8): pg_cron -> pg_net -> refresh-rates Edge Function.
-- Needs two Vault secrets created outside migrations:
--   project_url  e.g. https://<ref>.supabase.co
--   cron_secret  shared with the function's CRON_SECRET env var
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function public.invoke_refresh_rates(p_only text)
returns void
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
      || '/functions/v1/refresh-rates?only=' || p_only,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
$$;

revoke execute on function public.invoke_refresh_rates(text) from public, anon, authenticated;

select cron.schedule('refresh-fx', '0 * * * *', $$ select public.invoke_refresh_rates('fx') $$);
select cron.schedule('refresh-prices', '*/5 * * * *', $$ select public.invoke_refresh_rates('prices') $$);
