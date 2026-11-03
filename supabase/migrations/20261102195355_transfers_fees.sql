-- Transfers (F16) and transfer fees (F17). Follows docs/system-design.md 4.2 (fee_presets) and
-- 4.4 (a transfer is one group: out leg, in leg, optional fee leg, written atomically).

-- ---------------------------------------------------------------------------
-- fee_presets (4.2): admin-managed, readable by every signed-in user.
-- Money values are minor units of `asset` as strings; percentages are exact decimal strings.
--   fixed:   {"amount": "500"}
--   percent: {"percent": "1.85", "min"?: "500", "max"?: "2000"}
--   tiered:  [{"up_to"?: "100000", "amount": "500" | "percent": "1"}, ...]
-- ---------------------------------------------------------------------------

create function public.valid_fee_params(p_kind text, p_params jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'fixed' then
      jsonb_typeof(p_params) = 'object'
      and coalesce(p_params ->> 'amount', '') ~ '^\d{1,18}$'
    when 'percent' then
      jsonb_typeof(p_params) = 'object'
      and coalesce(p_params ->> 'percent', '') ~ '^\d{1,3}(\.\d{1,6})?$'
      and (p_params -> 'min' is null or p_params ->> 'min' ~ '^\d{1,18}$')
      and (p_params -> 'max' is null or p_params ->> 'max' ~ '^\d{1,18}$')
    when 'tiered' then
      jsonb_typeof(p_params) = 'array'
      and jsonb_array_length(p_params) > 0
      and not exists (
        select 1 from jsonb_array_elements(p_params) t
        where jsonb_typeof(t) <> 'object'
          or (t -> 'up_to' is not null and coalesce(t ->> 'up_to', '') !~ '^\d{1,18}$')
          or ((t -> 'amount' is null) = (t -> 'percent' is null))
          or (t -> 'amount' is not null and coalesce(t ->> 'amount', '') !~ '^\d{1,18}$')
          or (t -> 'percent' is not null
            and coalesce(t ->> 'percent', '') !~ '^\d{1,3}(\.\d{1,6})?$')
      )
    else false
  end;
$$;

create table public.fee_presets (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.asset_templates (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('fixed', 'percent', 'tiered')),
  params jsonb not null,
  asset text not null references public.assets (code),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fee_presets_params check (public.valid_fee_params(kind, params))
);

create index fee_presets_template on public.fee_presets (template_id, sort_order) where active;

alter table public.fee_presets enable row level security;

create policy "fee_presets: select" on public.fee_presets
  for select to authenticated using (true);
create policy "fee_presets: admin insert" on public.fee_presets
  for insert to authenticated with check ((select public.is_admin()));
create policy "fee_presets: admin update" on public.fee_presets
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "fee_presets: admin delete" on public.fee_presets
  for delete to authenticated using ((select public.is_admin()));

-- Starter presets: cash-out charges incl. VAT, as published on 2026-11-03. bKash from bkash.com;
-- Nagad and Rocket from third-party calculators (not confirmed on the operators' sites).
-- Admins correct them in the catalog (F31).
insert into public.fee_presets (template_id, name, kind, params, asset, sort_order)
select t.id, p.name, 'percent', jsonb_build_object('percent', p.percent), 'BDT', p.sort_order
from (values
  ('bKash', 'Cash out (agent)', '1.85', 10),
  ('bKash', 'Cash out (Priyo agent)', '1.395', 20),
  ('bKash', 'Cash out (ATM)', '1.49', 30),
  ('Nagad', 'Cash out (app)', '1.299', 10),
  ('Nagad', 'Cash out (*167#)', '1.5', 20),
  ('Rocket', 'Cash out (agent)', '1.67', 10),
  ('Rocket', 'Cash out (DBBL ATM/branch)', '0.9', 20)
) as p (template, name, percent, sort_order)
join public.asset_templates t on t.name = p.template;

-- ---------------------------------------------------------------------------
-- Ledger rules for transfer legs (4.4)
-- ---------------------------------------------------------------------------

create index transactions_user_group on public.transactions (user_id, group_id)
  where group_id is not null;

-- Out and fee legs take money out, in legs add it; transfer legs always belong to a group.
create function public.check_transfer_leg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind in ('transfer_out', 'transfer_in') and new.group_id is null then
    raise exception 'Transfer legs need a group' using errcode = '22023';
  end if;
  if (new.kind in ('transfer_out', 'fee') and new.amount >= 0)
    or (new.kind = 'transfer_in' and new.amount <= 0) then
    raise exception 'Invalid amount sign' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_transfer_leg() from public, anon, authenticated;

create trigger transactions_check_transfer_leg
  before insert or update on public.transactions
  for each row execute function public.check_transfer_leg();

-- Same as before, plus: transfer and fee legs can't be dated in the future either.
create or replace function public.check_transaction_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  if new.kind in ('expense', 'income', 'fee', 'transfer_out', 'transfer_in')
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
-- Transfer write RPCs (4.4 "Ledger writes"). Run as the caller, so RLS applies.
-- ---------------------------------------------------------------------------

-- BDT per major unit of `p_asset` for a new ledger row: null for BDT, else the client's rate
-- (Android offline) or the latest server rate.
create function public.resolve_rate_to_base(p_asset text, p_rate text)
returns numeric
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rate numeric;
begin
  if p_asset = 'BDT' then
    return null;
  end if;
  if p_rate is not null then
    if p_rate !~ '^\d{1,18}(\.\d{1,12})?$' then
      raise exception 'Invalid exchange rate' using errcode = '22023';
    end if;
    v_rate := p_rate::numeric;
    if v_rate = 0 then
      raise exception 'Invalid exchange rate' using errcode = '22023';
    end if;
    return v_rate;
  end if;
  v_rate := public.base_rate(p_asset);
  if v_rate is null then
    raise exception 'Exchange rate not available yet' using errcode = '55000';
  end if;
  return v_rate;
end;
$$;

revoke execute on function public.resolve_rate_to_base(text, text) from public, anon;
grant execute on function public.resolve_rate_to_base(text, text) to authenticated;

-- Writes a whole transfer group: out leg (`p_from_account_id`, −amount), in leg
-- (`p_to_account_id`, +received) and, when the fee is above zero, a fee leg on the From account
-- under the user's "Fees & Charges" category. Amounts are unsigned minor units as text; the
-- received amount is only used when the accounts' assets differ (same asset: it must match the
-- amount or be null). Leg ids are used on insert only. Last write wins on the out leg's
-- `updated_at`; returns false when a newer edit exists or the group was deleted.
create function public.upsert_transfer(
  p_group_id uuid,
  p_out_id uuid,
  p_in_id uuid,
  p_fee_id uuid,
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount text,
  p_received_amount text,
  p_fee_amount text,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_fee_note text default null,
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
  v_out public.transactions;
  v_fee_leg public.transactions;
  v_amount bigint;
  v_received bigint;
  v_fee bigint := 0;
  v_from_rate numeric;
  v_to_rate numeric;
  v_fee_category uuid;
  v_note text := nullif(trim(p_note), '');
  v_fee_note text;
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
  -- Separate checks: SQL doesn't promise to short-circuit before the cast.
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;
  if v_amount = 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;
  if p_from_account_id = p_to_account_id then
    raise exception 'Pick two different accounts' using errcode = '22023';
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

  if v_from.asset = v_to.asset then
    if nullif(p_received_amount, '') is not null and p_received_amount <> p_amount then
      raise exception 'Received amount must match the amount' using errcode = '22023';
    end if;
    v_received := v_amount;
  else
    if p_received_amount is null or p_received_amount !~ '^\d{1,18}$' then
      raise exception 'Enter the received amount' using errcode = '22023';
    end if;
    v_received := p_received_amount::bigint;
    if v_received = 0 then
      raise exception 'Enter the received amount' using errcode = '22023';
    end if;
  end if;

  if v_fee > 0 then
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
    v_fee_note := coalesce(nullif(trim(p_fee_note), ''), 'Transfer fee');
  end if;

  v_from_rate := public.resolve_rate_to_base(v_from.asset, p_from_rate);
  v_to_rate := public.resolve_rate_to_base(v_to.asset, p_to_rate);

  -- Lock the whole group, then decide on the out leg.
  perform 1 from public.transactions
  where group_id = p_group_id and user_id = v_uid
  for update;

  select * into v_out from public.transactions
  where group_id = p_group_id and user_id = v_uid and kind = 'transfer_out';

  if found then
    if v_out.updated_at >= p_updated_at or v_out.deleted_at is not null then
      return false;
    end if;

    update public.transactions set
      account_id = v_from.id,
      asset = v_from.asset,
      amount = -v_amount,
      base_amount = public.to_base_at(-v_amount, v_from.asset, v_from_rate),
      rate_to_base = v_from_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where id = v_out.id;

    update public.transactions set
      account_id = v_to.id,
      asset = v_to.asset,
      amount = v_received,
      base_amount = public.to_base_at(v_received, v_to.asset, v_to_rate),
      rate_to_base = v_to_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where group_id = p_group_id and user_id = v_uid and kind = 'transfer_in';

    -- Reuse the group's fee leg (live first, else the latest removed one) so ids stay stable.
    select * into v_fee_leg from public.transactions
    where group_id = p_group_id and user_id = v_uid and kind = 'fee'
    order by deleted_at is null desc, deleted_at desc
    limit 1;

    if found then
      if v_fee > 0 then
        update public.transactions set
          account_id = v_from.id,
          asset = v_from.asset,
          amount = -v_fee,
          base_amount = public.to_base_at(-v_fee, v_from.asset, v_from_rate),
          rate_to_base = v_from_rate,
          category_id = v_fee_category,
          occurred_at = p_occurred_at,
          note = v_fee_note,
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
      (p_out_id, v_uid, v_from.id, v_from.asset, 'transfer_out', -v_amount,
       public.to_base_at(-v_amount, v_from.asset, v_from_rate), v_from_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at),
      (p_in_id, v_uid, v_to.id, v_to.asset, 'transfer_in', v_received,
       public.to_base_at(v_received, v_to.asset, v_to_rate), v_to_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at);
  end if;

  if v_fee > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values (
      p_fee_id, v_uid, v_from.id, v_from.asset, 'fee', -v_fee,
      public.to_base_at(-v_fee, v_from.asset, v_from_rate), v_from_rate, v_fee_category,
      p_occurred_at, v_fee_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_transfer(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, text, timestamptz,
  text, text, text, text
) from public, anon;
grant execute on function public.upsert_transfer(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, text, timestamptz,
  text, text, text, text
) to authenticated;

-- Soft-deletes every live leg of a transfer with one `deleted_at`, so restore brings back
-- exactly those (a fee removed by an earlier edit stays removed). False when the group is
-- already deleted or has a newer edit.
create function public.delete_transfer(p_group_id uuid, p_updated_at timestamptz)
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
  where group_id = p_group_id and user_id = v_uid and kind = 'transfer_out';
  if not found or v_out.deleted_at is not null or v_out.updated_at >= p_updated_at then
    return false;
  end if;

  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where group_id = p_group_id and user_id = v_uid and deleted_at is null;
  return true;
end;
$$;

revoke execute on function public.delete_transfer(uuid, timestamptz) from public, anon;
grant execute on function public.delete_transfer(uuid, timestamptz) to authenticated;

-- Undo of delete_transfer. False when the group is live or has a newer edit.
create function public.restore_transfer(p_group_id uuid, p_updated_at timestamptz)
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
  where group_id = p_group_id and user_id = v_uid and kind = 'transfer_out';
  if not found or v_out.deleted_at is null or v_out.updated_at >= p_updated_at then
    return false;
  end if;

  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where group_id = p_group_id and user_id = v_uid and deleted_at = v_out.deleted_at;
  return true;
end;
$$;

revoke execute on function public.restore_transfer(uuid, timestamptz) from public, anon;
grant execute on function public.restore_transfer(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- list_transactions: one row per transfer (F16).
-- Same filters as before. A transfer comes back as its out leg with the in leg as `peer_*`;
-- the in leg (with the out leg as peer) is returned instead only when the account filter
-- matches the destination and not the source. Fee legs are ordinary rows.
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
  category_id uuid,
  occurred_at timestamptz,
  note text,
  source text,
  updated_at timestamptz,
  group_id uuid,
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
    t.rate_to_base::text, t.category_id, t.occurred_at, t.note, t.source, t.updated_at,
    t.group_id, peer.account_id, peer.asset, peer.amount::text,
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
    where t.kind in ('transfer_out', 'transfer_in')
      and p.user_id = t.user_id
      and p.group_id = t.group_id
      and p.deleted_at is null
      and p.kind = case t.kind when 'transfer_out' then 'transfer_in' else 'transfer_out' end
    limit 1
  ) peer on true
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.occurred_at >= p_start
    and t.occurred_at < p_end
    and (p_kinds is null or t.kind = any (p_kinds))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (t.kind <> 'transfer_in' or peer.account_id is null
      or (p_account_ids is not null and peer.account_id <> all (p_account_ids)))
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
