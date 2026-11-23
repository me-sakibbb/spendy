-- Crypto holdings, average-cost P&L, conversions and per-entry FX override (F33, F34, F35, F36).
-- Follows docs/system-design.md sections 4.2-4.4, 7 and 11.
-- Adds popular Binance crypto coins, transactions.realized_pnl_base, server-maintained chronological
-- average-cost recomputation, trade RPCs (upsert_trade/delete_trade/restore_trade), per-coin
-- reconcile with optional rate override, and trade pairing in list_transactions.

-- ---------------------------------------------------------------------------
-- F33: Seed popular Binance USDT coins in `assets` (admins can add more in /admin/assets).
-- ---------------------------------------------------------------------------

insert into public.assets (code, kind, scale, name, binance_symbol) values
  ('ETH', 'crypto', 8, 'Ethereum', 'ETHUSDT'),
  ('BNB', 'crypto', 8, 'BNB', 'BNBUSDT'),
  ('SOL', 'crypto', 8, 'Solana', 'SOLUSDT'),
  ('XRP', 'crypto', 6, 'XRP', 'XRPUSDT'),
  ('TON', 'crypto', 8, 'Toncoin', 'TONUSDT'),
  ('USDC', 'crypto', 6, 'USD Coin', 'USDCUSDT'),
  ('DOGE', 'crypto', 8, 'Dogecoin', 'DOGEUSDT'),
  ('ADA', 'crypto', 6, 'Cardano', 'ADAUSDT'),
  ('LTC', 'crypto', 8, 'Litecoin', 'LTCUSDT'),
  ('TRX', 'crypto', 6, 'TRON', 'TRXUSDT')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- F34: transactions.realized_pnl_base + ledger guards for trades (F36)
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column if not exists realized_pnl_base bigint;

-- Out and fee legs take money out, in legs add it; transfer and trade legs always belong to a group.
create or replace function public.check_transfer_leg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind in ('transfer_out', 'transfer_in', 'trade_out', 'trade_in')
    and new.group_id is null then
    raise exception 'Transfer and trade legs need a group' using errcode = '22023';
  end if;
  if (new.kind in ('transfer_out', 'trade_out', 'fee') and new.amount >= 0)
    or (new.kind in ('transfer_in', 'trade_in') and new.amount <= 0) then
    raise exception 'Invalid amount sign' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Keep earlier rules and also block future-dated trade legs.
create or replace function public.check_transaction_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  if new.kind in (
    'expense', 'income', 'fee', 'transfer_out', 'transfer_in',
    'trade_out', 'trade_in',
    'loan_out', 'loan_in', 'repay_in', 'repay_out'
  )
    and (tg_op = 'INSERT' or new.occurred_at is distinct from old.occurred_at)
    and new.occurred_at > now() + interval '5 minutes' then
    raise exception 'Date can''t be in the future' using errcode = '22023';
  end if;

  if new.kind not in ('expense', 'income', 'fee') then
    if new.category_id is not null then
      raise exception 'This entry has no category' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.category_id is null then
    raise exception 'Pick a category' using errcode = '22023';
  end if;

  if tg_op = 'INSERT'
    or new.category_id is distinct from old.category_id
    or new.kind is distinct from old.kind then
    select * into v_category from public.categories
    where id = new.category_id and user_id = new.user_id and deleted_at is null;
    if not found
      or v_category.kind <> (case when new.kind = 'income' then 'income' else 'expense' end) then
      raise exception 'Unknown category' using errcode = '22023';
    end if;
    if v_category.archived_at is not null then
      raise exception 'Category is archived' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- F34: Average-cost basis and realized P&L recomputation for crypto holdings.
-- Walks opening balance + live transactions in chronological order (occurred_at, created_at, id).
-- ---------------------------------------------------------------------------

create function public.recompute_crypto_cost_basis(p_account_id uuid, p_asset text)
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
  if v_asset_kind is distinct from 'crypto' then
    return;
  end if;

  select * into v_account from public.accounts where id = p_account_id;
  if not found then
    return;
  end if;

  -- Lock the balance row when present so concurrent writes serialize cleanly.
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

revoke execute on function public.recompute_crypto_cost_basis(uuid, text)
  from public, anon, authenticated;

-- Triggered after ledger changes to columns that affect holdings or cost basis.
-- `realized_pnl_base` is intentionally omitted from the UPDATE OF column list so updates inside
-- `recompute_crypto_cost_basis` never re-trigger recursion.
create function public.sync_crypto_cost_basis()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    if tg_op = 'DELETE'
      or old.account_id is distinct from new.account_id
      or old.asset is distinct from new.asset then
      perform public.recompute_crypto_cost_basis(old.account_id, old.asset);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recompute_crypto_cost_basis(new.account_id, new.asset);
  end if;
  return null;
end;
$$;

revoke execute on function public.sync_crypto_cost_basis() from public, anon, authenticated;

create trigger transactions_sync_crypto_cost
  after insert or delete or update of account_id, asset, kind, amount, base_amount, occurred_at, deleted_at
  on public.transactions
  for each row execute function public.sync_crypto_cost_basis();

-- Seed cost_base for new accounts with a crypto opening balance too.
create or replace function public.seed_account_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bump_account_balance(new.id, new.asset, new.user_id, new.opening_balance);
  perform public.recompute_crypto_cost_basis(new.id, new.asset);
  return null;
end;
$$;

-- Backfill existing crypto holdings' cost_base.
do $$
declare
  v_row record;
begin
  for v_row in
    select b.account_id, b.asset
    from public.account_balances b
    join public.assets a on a.code = b.asset
    where a.kind = 'crypto'
  loop
    perform public.recompute_crypto_cost_basis(v_row.account_id, v_row.asset);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- F36: Crypto conversion / trade RPCs (upsert_trade, delete_trade, restore_trade).
-- Run as the caller (RLS applies). Money is passed as unsigned minor-unit text.
-- ---------------------------------------------------------------------------

create function public.upsert_trade(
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
    raise exception 'Pick two different coins or accounts' using errcode = '22023';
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

  if v_from_asset.kind <> 'crypto' and v_to_asset.kind <> 'crypto' then
    raise exception 'Use Transfer for fiat-to-fiat moves' using errcode = '22023';
  end if;

  if v_from_asset.code <> v_from.asset
    and (v_from.type <> 'crypto_exchange' or v_from_asset.kind <> 'crypto') then
    raise exception 'This account cannot hold %', v_from_asset.code using errcode = '22023';
  end if;
  if v_to_asset.code <> v_to.asset
    and (v_to.type <> 'crypto_exchange' or v_to_asset.kind <> 'crypto') then
    raise exception 'This account cannot hold %', v_to_asset.code using errcode = '22023';
  end if;

  if v_fee > 0 then
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
  end if;

  -- Exact BDT valuation rules (system-design 4.4 / decisions 2026-11-23):
  -- 1. BDT -> Crypto: cost of bought crypto equals BDT spent (unless overridden).
  -- 2. Crypto -> BDT: proceeds of sold crypto equals BDT received (unless overridden).
  -- 3. Non-BDT -> Non-BDT: sold side valued at live/override rate, acquired side inherits that BDT cost.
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

  -- Lock the group, then apply LWW on trade_out.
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

revoke execute on function public.upsert_trade(
  uuid, uuid, uuid, uuid, uuid, text, uuid, text, text, text, text, timestamptz, text, timestamptz,
  text, text, text
) from public, anon;
grant execute on function public.upsert_trade(
  uuid, uuid, uuid, uuid, uuid, text, uuid, text, text, text, text, timestamptz, text, timestamptz,
  text, text, text
) to authenticated;

create function public.delete_trade(p_group_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_out public.transactions;
begin
  perform 1 from public.transactions
  where group_id = p_group_id and user_id = v_uid
  for update;

  select * into v_out from public.transactions
  where group_id = p_group_id and user_id = v_uid and kind = 'trade_out';
  if not found or v_out.deleted_at is not null or v_out.updated_at >= p_updated_at then
    return false;
  end if;

  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where group_id = p_group_id and user_id = v_uid and deleted_at is null;
  return true;
end;
$$;

revoke execute on function public.delete_trade(uuid, timestamptz) from public, anon;
grant execute on function public.delete_trade(uuid, timestamptz) to authenticated;

create function public.restore_trade(p_group_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_out public.transactions;
begin
  perform 1 from public.transactions
  where group_id = p_group_id and user_id = v_uid
  for update;

  select * into v_out from public.transactions
  where group_id = p_group_id and user_id = v_uid and kind = 'trade_out';
  if not found or v_out.deleted_at is null or v_out.updated_at >= p_updated_at then
    return false;
  end if;

  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where group_id = p_group_id and user_id = v_uid and deleted_at = v_out.deleted_at;
  return true;
end;
$$;

revoke execute on function public.restore_trade(uuid, timestamptz) from public, anon;
grant execute on function public.restore_trade(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- F5, F33, F34: Extend reconcile_account to support per-coin reconcile & Add holding with cost basis.
-- ---------------------------------------------------------------------------

drop function public.reconcile_account(uuid, text, text);

create function public.reconcile_account(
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
    if v_account.type <> 'crypto_exchange' or v_asset_kind is distinct from 'crypto' then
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

revoke execute on function public.reconcile_account(uuid, text, text, text, text) from public, anon;
grant execute on function public.reconcile_account(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- list_transactions: pair trade_out/trade_in like transfers and return realized_pnl_base.
-- ---------------------------------------------------------------------------

drop function public.list_transactions(
  timestamptz, timestamptz, text[], uuid[], uuid[], uuid[], text, text, text, timestamptz, uuid, integer
);

create function public.list_transactions(
  p_start timestamptz,
  p_end timestamptz,
  p_kinds text[] default null,
  p_category_ids uuid[] default null,
  p_account_ids uuid[] default null,
  p_tag_ids uuid[] default null,
  p_min_base text default null,
  p_max_base text default null,
  p_search text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  kind text,
  account_id uuid,
  asset text,
  amount text,
  base_amount text,
  rate_to_base text,
  realized_pnl_base text,
  category_id uuid,
  occurred_at timestamptz,
  note text,
  source text,
  updated_at timestamptz,
  group_id uuid,
  loan_id uuid,
  peer_account_id uuid,
  peer_asset text,
  peer_amount text,
  tags jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    t.id, t.kind, t.account_id, t.asset, t.amount::text, t.base_amount::text,
    t.rate_to_base::text, t.realized_pnl_base::text, t.category_id, t.occurred_at, t.note,
    t.source, t.updated_at, t.group_id, t.loan_id, peer.account_id, peer.asset, peer.amount::text,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by lower(g.name))
      from public.transaction_tags tt
      join public.tags g on g.id = tt.tag_id
      where tt.transaction_id = t.id and tt.deleted_at is null and g.deleted_at is null
    ), '[]'::jsonb)
  from public.transactions t
  left join lateral (
    select p.account_id, p.asset, p.amount
    from public.transactions p
    where t.kind in ('transfer_out', 'transfer_in', 'trade_out', 'trade_in')
      and p.user_id = t.user_id
      and p.group_id = t.group_id
      and p.deleted_at is null
      and p.kind = case t.kind
        when 'transfer_out' then 'transfer_in'
        when 'transfer_in' then 'transfer_out'
        when 'trade_out' then 'trade_in'
        when 'trade_in' then 'trade_out'
      end
    limit 1
  ) peer on true
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.occurred_at >= p_start
    and t.occurred_at < p_end
    and (p_kinds is null or t.kind = any (p_kinds))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (
      t.kind not in ('transfer_in', 'trade_in')
      or peer.account_id is null
      or (p_account_ids is not null and peer.account_id <> all (p_account_ids))
    )
    and (p_tag_ids is null or exists (
      select 1 from public.transaction_tags tt
      where tt.transaction_id = t.id and tt.deleted_at is null and tt.tag_id = any (p_tag_ids)
    ))
    and (p_min_base is null or abs(t.base_amount) >= p_min_base::bigint)
    and (p_max_base is null or abs(t.base_amount) <= p_max_base::bigint)
    and (nullif(trim(p_search), '') is null or t.note ilike
      '%' || replace(replace(replace(trim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    and (p_cursor_at is null or (t.occurred_at, t.id) < (p_cursor_at, p_cursor_id))
  order by t.occurred_at desc, t.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

revoke execute on function public.list_transactions(
  timestamptz, timestamptz, text[], uuid[], uuid[], uuid[], text, text, text, timestamptz, uuid, integer
) from public, anon;
grant execute on function public.list_transactions(
  timestamptz, timestamptz, text[], uuid[], uuid[], uuid[], text, text, text, timestamptz, uuid, integer
) to authenticated;
