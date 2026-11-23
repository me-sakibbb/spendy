-- Dynamic Binance coins, US & DSE stock portfolios, Virtual card & Transit card templates.
-- Follows docs/system-design.md sections 4.2-4.4, 7 and 8.
-- Adds stock_prices cache, expands assets (kind='stock', market_symbol, quote_currency, wider code),
-- adds account types ('stock_broker', 'virtual_card', 'transit_card') and catalog templates,
-- and extends base_rate, create_account, check_transaction_account, recompute_crypto_cost_basis,
-- reconcile_account and upsert_trade to support stock holdings with full average-cost P&L.

-- ---------------------------------------------------------------------------
-- 1. Expand public.assets to support dynamic Binance coins & US/DSE stocks
-- ---------------------------------------------------------------------------

alter table public.assets drop constraint if exists assets_code_check;
alter table public.assets
  add constraint assets_code_check check (code ~ '^[A-Z0-9:._-]{1,24}$');

alter table public.assets drop constraint if exists assets_kind_check;
alter table public.assets
  add constraint assets_kind_check check (kind in ('fiat', 'crypto', 'stock'));

alter table public.assets
  add column if not exists market_symbol text,
  add column if not exists quote_currency text
    check (quote_currency is null or quote_currency in ('USDT', 'USD', 'BDT'));

update public.assets
set quote_currency = 'USDT'
where kind = 'crypto' and quote_currency is null;

-- ---------------------------------------------------------------------------
-- 2. Stock prices cache (4.2): readable by signed-in users, written server-side only
-- ---------------------------------------------------------------------------

create table if not exists public.stock_prices (
  symbol text primary key,
  price numeric(30, 12) not null check (price > 0),
  currency text not null check (currency in ('USD', 'BDT')),
  fetched_at timestamptz not null default now()
);

alter table public.stock_prices enable row level security;

drop policy if exists "stock_prices: select" on public.stock_prices;
create policy "stock_prices: select" on public.stock_prices
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 3. Expand account types & add Stocks, Virtual card, Transit card templates
-- ---------------------------------------------------------------------------

alter table public.asset_templates drop constraint if exists asset_templates_type_check;
alter table public.asset_templates
  add constraint asset_templates_type_check check (type in (
    'cash', 'mobile_wallet', 'bank', 'crypto_exchange',
    'stock_broker', 'virtual_card', 'transit_card', 'custom'
  ));

alter table public.accounts drop constraint if exists accounts_type_check;
alter table public.accounts
  add constraint accounts_type_check check (type in (
    'cash', 'mobile_wallet', 'bank', 'crypto_exchange',
    'stock_broker', 'virtual_card', 'transit_card', 'custom'
  ));

insert into public.asset_templates (name, type, icon, color, default_asset, sort_order)
select v.name, v.type, v.icon, v.color, v.default_asset, v.sort_order
from (values
  ('Stocks', 'stock_broker', 'trending-up', '#14B8A6', 'USD', 70),
  ('Virtual card', 'virtual_card', 'credit-card', '#A855F7', 'USD', 80),
  ('Transit card', 'transit_card', 'train-front', '#0EA5E9', 'BDT', 90)
) as v(name, type, icon, color, default_asset, sort_order)
where not exists (
  select 1 from public.asset_templates t where t.type = v.type
);

-- ---------------------------------------------------------------------------
-- 4. Update base_rate() to value crypto and stocks (DSE in BDT, US in USD -> BDT)
-- ---------------------------------------------------------------------------

create or replace function public.base_rate(p_asset text)
returns numeric
language sql
stable
set search_path = ''
as $$
  with usd as (
    select rate from public.fx_rates where base = 'USD' and quote = 'BDT'
  ),
  usdt as (
    select coalesce(
      (select rate from public.fx_rates where base = 'USDT' and quote = 'BDT'),
      (select rate from usd)
    ) as rate
  )
  select case
    when p_asset = 'BDT' then 1::numeric
    when p_asset = 'USD' then (select rate from usd)
    when p_asset = 'USDT' then (select rate from usdt)
    else (
      select case
        when a.kind = 'crypto' then (
          select p.price_usdt * (select rate from usdt)
          from public.crypto_prices p
          where p.symbol = a.binance_symbol
        )
        when a.kind = 'stock' then (
          select case
            when sp.currency = 'BDT' then sp.price
            when sp.currency = 'USD' then sp.price * (select rate from usd)
            else null
          end
          from public.stock_prices sp
          where sp.symbol = a.market_symbol
        )
        else null
      end
      from public.assets a
      where a.code = p_asset
    )
  end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Update create_account() to allow currency choice on virtual_card & stock_broker
--    and custom accounts for virtual_card & transit_card.
-- ---------------------------------------------------------------------------

create or replace function public.create_account(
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
    if v_template.type in ('virtual_card', 'stock_broker')
      and p_asset in ('BDT', 'USD') then
      v_asset := p_asset;
    else
      v_asset := v_template.default_asset;
    end if;
  elsif v_type is null
    or v_type not in ('cash', 'mobile_wallet', 'bank', 'virtual_card', 'transit_card', 'custom')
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

-- ---------------------------------------------------------------------------
-- 6. Extend ledger guards, average-cost basis, reconcile & trades for stocks
-- ---------------------------------------------------------------------------

create or replace function public.check_transaction_account()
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
    if not (
      (v_account.type = 'crypto_exchange' and v_asset_kind = 'crypto')
      or (v_account.type = 'stock_broker' and v_asset_kind = 'stock')
    ) then
      raise exception 'Amount must be in the account''s currency' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' and v_account.archived_at is not null then
    raise exception 'Account is archived' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.recompute_crypto_cost_basis(p_account_id uuid, p_asset text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asset_kind text;
  v_account public.accounts;
  v_qty bigint := 0;
  v_cost bigint := 0;
  v_sell_qty bigint;
  v_removed_qty bigint;
  v_removed_cost bigint;
  v_pnl bigint;
  v_tx record;
begin
  select kind into v_asset_kind from public.assets where code = p_asset;
  if v_asset_kind not in ('crypto', 'stock') then
    return;
  end if;

  select * into v_account from public.accounts where id = p_account_id;
  if not found then
    return;
  end if;

  perform 1 from public.account_balances
  where account_id = p_account_id and asset = p_asset
  for update;

  if v_account.asset = p_asset and v_account.opening_balance > 0 then
    v_qty := v_account.opening_balance;
    v_cost := coalesce(public.to_base(v_account.opening_balance, p_asset), 0);
  end if;

  for v_tx in
    select id, kind, amount, base_amount, realized_pnl_base
    from public.transactions
    where account_id = p_account_id
      and asset = p_asset
      and deleted_at is null
    order by occurred_at asc, created_at asc, id asc
  loop
    if v_tx.amount > 0 then
      if v_qty < 0 then
        v_qty := v_qty + v_tx.amount;
        if v_qty > 0 then
          v_cost := round((abs(v_tx.base_amount)::numeric * v_qty::numeric) / v_tx.amount::numeric)::bigint;
        else
          v_cost := 0;
        end if;
      else
        v_qty := v_qty + v_tx.amount;
        v_cost := v_cost + abs(v_tx.base_amount);
      end if;

      if v_tx.realized_pnl_base is not null then
        update public.transactions set realized_pnl_base = null where id = v_tx.id;
      end if;
    elsif v_tx.amount < 0 then
      v_sell_qty := -v_tx.amount;
      if v_qty > 0 then
        v_removed_qty := least(v_sell_qty, v_qty);
        v_removed_cost := round((v_cost::numeric * v_removed_qty::numeric) / v_qty::numeric)::bigint;
        v_qty := v_qty - v_sell_qty;
        v_cost := greatest(0, v_cost - v_removed_cost);
      else
        v_removed_cost := 0;
        v_qty := v_qty - v_sell_qty;
        v_cost := 0;
      end if;

      if v_tx.kind = 'trade_out' then
        v_pnl := abs(v_tx.base_amount) - v_removed_cost;
        if v_tx.realized_pnl_base is distinct from v_pnl then
          update public.transactions set realized_pnl_base = v_pnl where id = v_tx.id;
        end if;
      elsif v_tx.realized_pnl_base is not null then
        update public.transactions set realized_pnl_base = null where id = v_tx.id;
      end if;
    end if;
  end loop;

  update public.account_balances
  set cost_base = v_cost, updated_at = now()
  where account_id = p_account_id and asset = p_asset;
end;
$$;

create or replace function public.reconcile_account(
  p_account_id uuid,
  p_actual_balance text,
  p_note text default null,
  p_asset text default null,
  p_rate_to_base text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_asset text;
  v_asset_kind text;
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

  v_asset := coalesce(nullif(trim(p_asset), ''), v_account.asset);
  if v_asset <> v_account.asset then
    select kind into v_asset_kind from public.assets where code = v_asset;
    if not (
      (v_account.type = 'crypto_exchange' and v_asset_kind = 'crypto')
      or (v_account.type = 'stock_broker' and v_asset_kind = 'stock')
    ) then
      raise exception 'This account cannot hold %', v_asset using errcode = '22023';
    end if;
  end if;

  select balance into v_balance from public.account_balances
  where account_id = p_account_id and asset = v_asset;
  v_delta := p_actual_balance::bigint - coalesce(v_balance, 0);
  if v_delta = 0 then
    return;
  end if;

  v_rate := public.resolve_rate_to_base(v_asset, p_rate_to_base);

  insert into public.transactions (
    user_id, account_id, asset, kind, amount, base_amount, rate_to_base, note
  )
  values (
    v_uid, v_account.id, v_asset, 'adjustment', v_delta,
    public.to_base_at(v_delta, v_asset, v_rate),
    v_rate,
    nullif(trim(p_note), '')
  );
end;
$$;

create or replace function public.upsert_trade(
  p_group_id uuid,
  p_out_id uuid,
  p_in_id uuid,
  p_fee_id uuid,
  p_from_account_id uuid,
  p_from_asset text,
  p_to_account_id uuid,
  p_to_asset text,
  p_amount text,
  p_received_amount text,
  p_fee_amount text,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_from_rate text default null,
  p_to_rate text default null,
  p_source text default 'manual'
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_from public.accounts;
  v_to public.accounts;
  v_from_asset public.assets;
  v_to_asset public.assets;
  v_out public.transactions;
  v_fee_leg public.transactions;
  v_amount bigint;
  v_received bigint;
  v_fee bigint := 0;
  v_from_rate numeric;
  v_to_rate numeric;
  v_from_base bigint;
  v_to_base bigint;
  v_fee_category uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_group_id is null or p_out_id is null or p_in_id is null or p_fee_id is null then
    raise exception 'Missing ids' using errcode = '22023';
  end if;
  if p_updated_at is null or p_occurred_at is null then
    raise exception 'Missing timestamps' using errcode = '22023';
  end if;
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter the amount sold' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;
  if v_amount <= 0 then
    raise exception 'Enter the amount sold' using errcode = '22023';
  end if;
  if p_received_amount is null or p_received_amount !~ '^\d{1,18}$' then
    raise exception 'Enter the amount received' using errcode = '22023';
  end if;
  v_received := p_received_amount::bigint;
  if v_received <= 0 then
    raise exception 'Enter the amount received' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;

  if p_from_account_id = p_to_account_id and p_from_asset = p_to_asset then
    raise exception 'Pick two different assets or accounts' using errcode = '22023';
  end if;

  select * into v_from from public.accounts
  where id = p_from_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  select * into v_to from public.accounts
  where id = p_to_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  select * into v_from_asset from public.assets where code = p_from_asset;
  if not found then
    raise exception 'Unknown asset' using errcode = '22023';
  end if;
  select * into v_to_asset from public.assets where code = p_to_asset;
  if not found then
    raise exception 'Unknown asset' using errcode = '22023';
  end if;

  if v_from_asset.kind not in ('crypto', 'stock')
    and v_to_asset.kind not in ('crypto', 'stock') then
    raise exception 'Use Transfer for fiat-to-fiat moves' using errcode = '22023';
  end if;

  if v_from_asset.code <> v_from.asset and not (
    (v_from.type = 'crypto_exchange' and v_from_asset.kind = 'crypto')
    or (v_from.type = 'stock_broker' and v_from_asset.kind = 'stock')
  ) then
    raise exception 'This account cannot hold %', v_from_asset.code using errcode = '22023';
  end if;
  if v_to_asset.code <> v_to.asset and not (
    (v_to.type = 'crypto_exchange' and v_to_asset.kind = 'crypto')
    or (v_to.type = 'stock_broker' and v_to_asset.kind = 'stock')
  ) then
    raise exception 'This account cannot hold %', v_to_asset.code using errcode = '22023';
  end if;

  if v_fee > 0 then
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
  end if;

  if v_from_asset.code = 'BDT' then
    v_from_rate := null;
    v_from_base := v_amount;
    if p_to_rate is not null then
      v_to_rate := public.resolve_rate_to_base(v_to_asset.code, p_to_rate);
      v_to_base := public.to_base_at(v_received, v_to_asset.code, v_to_rate);
    else
      v_to_rate := round(
        (v_amount::numeric * power(10::numeric, v_to_asset.scale - 2)) / v_received::numeric,
        12
      );
      if v_to_rate <= 0 then
        v_to_rate := 0.000000000001;
      end if;
      v_to_base := v_amount;
    end if;
  elsif v_to_asset.code = 'BDT' then
    v_to_rate := null;
    v_to_base := v_received;
    if p_from_rate is not null then
      v_from_rate := public.resolve_rate_to_base(v_from_asset.code, p_from_rate);
      v_from_base := public.to_base_at(v_amount, v_from_asset.code, v_from_rate);
    else
      v_from_rate := round(
        (v_received::numeric * power(10::numeric, v_from_asset.scale - 2)) / v_amount::numeric,
        12
      );
      if v_from_rate <= 0 then
        v_from_rate := 0.000000000001;
      end if;
      v_from_base := v_received;
    end if;
  else
    v_from_rate := public.resolve_rate_to_base(v_from_asset.code, p_from_rate);
    v_from_base := public.to_base_at(v_amount, v_from_asset.code, v_from_rate);
    if p_to_rate is not null then
      v_to_rate := public.resolve_rate_to_base(v_to_asset.code, p_to_rate);
      v_to_base := public.to_base_at(v_received, v_to_asset.code, v_to_rate);
    else
      v_to_rate := round(
        (v_from_base::numeric * power(10::numeric, v_to_asset.scale - 2)) / v_received::numeric,
        12
      );
      if v_to_rate <= 0 then
        v_to_rate := coalesce(public.base_rate(v_to_asset.code), 0.000000000001);
      end if;
      v_to_base := v_from_base;
    end if;
  end if;

  perform 1 from public.transactions
  where group_id = p_group_id and user_id = v_uid
  for update;

  select * into v_out from public.transactions
  where group_id = p_group_id and user_id = v_uid and kind = 'trade_out';

  if found then
    if v_out.updated_at >= p_updated_at or v_out.deleted_at is not null then
      return false;
    end if;

    update public.transactions set
      account_id = v_from.id,
      asset = v_from_asset.code,
      amount = -v_amount,
      base_amount = -v_from_base,
      rate_to_base = v_from_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where id = v_out.id;

    update public.transactions set
      account_id = v_to.id,
      asset = v_to_asset.code,
      amount = v_received,
      base_amount = v_to_base,
      rate_to_base = v_to_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where group_id = p_group_id and user_id = v_uid and kind = 'trade_in';

    select * into v_fee_leg from public.transactions
    where group_id = p_group_id and user_id = v_uid and kind = 'fee'
    order by deleted_at is null desc, deleted_at desc
    limit 1;

    if found then
      if v_fee > 0 then
        update public.transactions set
          account_id = v_from.id,
          asset = v_from_asset.code,
          amount = -v_fee,
          base_amount = public.to_base_at(-v_fee, v_from_asset.code, v_from_rate),
          rate_to_base = v_from_rate,
          category_id = v_fee_category,
          occurred_at = p_occurred_at,
          note = 'Trade fee',
          deleted_at = null,
          updated_at = p_updated_at
        where id = v_fee_leg.id;
      elsif v_fee_leg.deleted_at is null then
        update public.transactions
        set deleted_at = p_updated_at, updated_at = p_updated_at
        where id = v_fee_leg.id;
      end if;
      return true;
    end if;
  else
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values
      (p_out_id, v_uid, v_from.id, v_from_asset.code, 'trade_out', -v_amount,
       -v_from_base, v_from_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at),
      (p_in_id, v_uid, v_to.id, v_to_asset.code, 'trade_in', v_received,
       v_to_base, v_to_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at);
  end if;

  if v_fee > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values (
      p_fee_id, v_uid, v_from.id, v_from_asset.code, 'fee', -v_fee,
      public.to_base_at(-v_fee, v_from_asset.code, v_from_rate), v_from_rate, v_fee_category,
      p_occurred_at, 'Trade fee', p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;
  return true;
end;
$$;
