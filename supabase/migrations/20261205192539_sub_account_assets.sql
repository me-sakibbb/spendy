-- Sub-account (holding) asset selection for portfolio accounts (F33, F16, F8, F10).
-- Follows docs/system-design.md sections 4.2, 4.4, 7 and 11.
-- Adds resolve_account_asset() and optional trailing asset parameters on upsert_transfer,
-- upsert_transaction, upsert_recurring_rule, and confirm_recurring_occurrence.

-- ---------------------------------------------------------------------------
-- 1. resolve_account_asset
-- ---------------------------------------------------------------------------

create function public.resolve_account_asset(
  p_account public.accounts,
  p_asset text default null
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_asset text := coalesce(nullif(trim(p_asset), ''), p_account.asset);
begin
  if v_asset <> p_account.asset then
    if p_account.type not in ('crypto_exchange', 'stock_broker') then
      raise exception 'This account only supports its primary currency' using errcode = '22023';
    end if;
    if not exists (select 1 from public.assets where code = v_asset) then
      raise exception 'Unknown asset' using errcode = '22023';
    end if;
  end if;
  return v_asset;
end;
$$;

revoke execute on function public.resolve_account_asset(public.accounts, text) from public, anon;
grant execute on function public.resolve_account_asset(public.accounts, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. upsert_transfer (with optional p_from_asset / p_to_asset)
-- ---------------------------------------------------------------------------

drop function public.upsert_transfer(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, text, timestamptz,
  text, text, text, text
);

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
  p_source text default 'manual',
  p_from_asset text default null,
  p_to_asset text default null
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
  v_from_asset text;
  v_to_asset text;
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

  v_from_asset := public.resolve_account_asset(v_from, p_from_asset);
  v_to_asset := public.resolve_account_asset(v_to, p_to_asset);

  if v_from_asset = v_to_asset then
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

  v_from_rate := public.resolve_rate_to_base(v_from_asset, p_from_rate);
  v_to_rate := public.resolve_rate_to_base(v_to_asset, p_to_rate);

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
      asset = v_from_asset,
      amount = -v_amount,
      base_amount = public.to_base_at(-v_amount, v_from_asset, v_from_rate),
      rate_to_base = v_from_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where id = v_out.id;

    update public.transactions set
      account_id = v_to.id,
      asset = v_to_asset,
      amount = v_received,
      base_amount = public.to_base_at(v_received, v_to_asset, v_to_rate),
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
          asset = v_from_asset,
          amount = -v_fee,
          base_amount = public.to_base_at(-v_fee, v_from_asset, v_from_rate),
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
      (p_out_id, v_uid, v_from.id, v_from_asset, 'transfer_out', -v_amount,
       public.to_base_at(-v_amount, v_from_asset, v_from_rate), v_from_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at),
      (p_in_id, v_uid, v_to.id, v_to_asset, 'transfer_in', v_received,
       public.to_base_at(v_received, v_to_asset, v_to_rate), v_to_rate,
       p_occurred_at, v_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at);
  end if;

  if v_fee > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values (
      p_fee_id, v_uid, v_from.id, v_from_asset, 'fee', -v_fee,
      public.to_base_at(-v_fee, v_from_asset, v_from_rate), v_from_rate, v_fee_category,
      p_occurred_at, v_fee_note, p_group_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_transfer(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, text, timestamptz,
  text, text, text, text, text, text
) from public, anon;
grant execute on function public.upsert_transfer(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, text, timestamptz,
  text, text, text, text, text, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. upsert_transaction (with optional p_asset)
-- ---------------------------------------------------------------------------

drop function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text, text, uuid
);

create function public.upsert_transaction(
  p_id uuid,
  p_kind text,
  p_account_id uuid,
  p_amount text,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_note text,
  p_tags text[],
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_source text default 'manual',
  p_fee_amount text default '0',
  p_fee_id uuid default null,
  p_asset text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_asset text;
  v_existing public.transactions;
  v_fee_leg public.transactions;
  v_amount bigint;
  v_fee bigint := 0;
  v_rate numeric;
  v_base bigint;
  v_fee_category uuid;
  v_group_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_kind not in ('expense', 'income') then
    raise exception 'Invalid transaction type' using errcode = '22023';
  end if;
  -- Separate checks: SQL doesn't promise to short-circuit before the cast.
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_amount::bigint = 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'Add a note' using errcode = '22023';
  end if;
  if p_updated_at is null or p_occurred_at is null then
    raise exception 'Missing timestamps' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  v_asset := public.resolve_account_asset(v_account, p_asset);

  if v_fee > 0 then
    if p_kind <> 'expense' then
      raise exception 'Only expenses can have a transaction fee' using errcode = '22023';
    end if;
    if v_account.type = 'cash' then
      raise exception 'Cash accounts can''t have a transaction fee' using errcode = '22023';
    end if;
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
  end if;

  v_amount := case when p_kind = 'expense' then -p_amount::bigint else p_amount::bigint end;
  v_rate := public.resolve_rate_to_base(v_asset, p_rate_to_base);
  v_base := public.to_base_at(v_amount, v_asset, v_rate);

  select * into v_existing from public.transactions
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.kind not in ('expense', 'income') then
      raise exception 'This entry can''t be edited here' using errcode = '22023';
    end if;
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;

    if v_existing.group_id is not null then
      perform 1 from public.transactions
      where group_id = v_existing.group_id and user_id = v_uid
      for update;
    end if;

    v_group_id := coalesce(v_existing.group_id, case when v_fee > 0 then p_id else null end);

    update public.transactions set
      kind = p_kind,
      account_id = v_account.id,
      asset = v_asset,
      amount = v_amount,
      base_amount = v_base,
      rate_to_base = v_rate,
      category_id = p_category_id,
      occurred_at = p_occurred_at,
      note = nullif(trim(p_note), ''),
      group_id = v_group_id,
      updated_at = p_updated_at
    where id = p_id;

    if v_group_id is not null then
      select * into v_fee_leg from public.transactions
      where group_id = v_group_id and user_id = v_uid and kind = 'fee'
      order by deleted_at is null desc, deleted_at desc
      limit 1;

      if found then
        if v_fee > 0 then
          update public.transactions set
            account_id = v_account.id,
            asset = v_asset,
            amount = -v_fee,
            base_amount = public.to_base_at(-v_fee, v_asset, v_rate),
            rate_to_base = v_rate,
            category_id = v_fee_category,
            occurred_at = p_occurred_at,
            note = 'Transaction fee',
            deleted_at = null,
            updated_at = p_updated_at
          where id = v_fee_leg.id;
        elsif v_fee_leg.deleted_at is null then
          update public.transactions
          set deleted_at = p_updated_at, updated_at = p_updated_at
          where id = v_fee_leg.id;
        end if;
      elsif v_fee > 0 then
        insert into public.transactions (
          id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
          occurred_at, note, group_id, source, created_at, updated_at
        )
        values (
          coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_asset, 'fee',
          -v_fee, public.to_base_at(-v_fee, v_asset, v_rate), v_rate, v_fee_category,
          p_occurred_at, 'Transaction fee', v_group_id, coalesce(p_source, 'manual'),
          p_updated_at, p_updated_at
        );
      end if;
    end if;
  else
    v_group_id := case when v_fee > 0 then p_id else null end;

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_asset, p_kind, v_amount, v_base, v_rate, p_category_id,
      p_occurred_at, nullif(trim(p_note), ''), v_group_id, coalesce(p_source, 'manual'),
      p_updated_at, p_updated_at
    );

    if v_fee > 0 then
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
        occurred_at, note, group_id, source, created_at, updated_at
      )
      values (
        coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_asset, 'fee',
        -v_fee, public.to_base_at(-v_fee, v_asset, v_rate), v_rate, v_fee_category,
        p_occurred_at, 'Transaction fee', v_group_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );
    end if;
  end if;

  perform public.set_transaction_tags(p_id, p_tags, p_updated_at);
  return true;
end;
$$;

revoke execute on function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text, text, uuid, text
) from public, anon;
grant execute on function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text, text, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. upsert_recurring_rule (with optional p_asset)
-- ---------------------------------------------------------------------------

drop function public.upsert_recurring_rule(
  uuid, text, uuid, text, uuid, text, text[], text, text, integer, smallint[], smallint,
  date, text, smallint, date, integer, timestamptz
);

create function public.upsert_recurring_rule(
  p_id uuid,
  p_kind text,
  p_account_id uuid,
  p_amount text,
  p_category_id uuid,
  p_note text,
  p_tags text[],
  p_freq text,
  p_interval_unit text,
  p_interval_count integer,
  p_by_weekday smallint[],
  p_by_monthday smallint,
  p_next_due_date date,
  p_mode text,
  p_remind_days_before smallint,
  p_ends_at date,
  p_remaining_occurrences integer,
  p_updated_at timestamptz,
  p_asset text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_asset text;
  v_category public.categories;
  v_existing public.recurring_rules;
  v_amount bigint;
  v_unit text;
  v_interval integer;
  v_weekdays smallint[];
  v_monthday smallint;
  v_tags text[];
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_kind not in ('expense', 'income') then
    raise exception 'Invalid recurring type' using errcode = '22023';
  end if;
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;
  if v_amount <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'Add a name or note' using errcode = '22023';
  end if;
  if p_next_due_date is null or p_updated_at is null then
    raise exception 'Missing schedule date' using errcode = '22023';
  end if;
  if p_freq not in ('daily', 'weekly', 'monthly', 'yearly', 'custom') then
    raise exception 'Invalid frequency' using errcode = '22023';
  end if;
  if p_mode not in ('confirm', 'auto') then
    raise exception 'Invalid posting mode' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  v_asset := public.resolve_account_asset(v_account, p_asset);

  select * into v_category from public.categories
  where id = p_category_id and user_id = v_uid and deleted_at is null;
  if not found or v_category.kind <> p_kind then
    raise exception 'Category does not match type' using errcode = '22023';
  end if;

  v_unit := case p_freq
    when 'daily' then 'day'
    when 'weekly' then 'week'
    when 'monthly' then 'month'
    when 'yearly' then 'year'
    else coalesce(p_interval_unit, 'month')
  end;
  if v_unit not in ('day', 'week', 'month', 'year') then
    raise exception 'Invalid interval unit' using errcode = '22023';
  end if;
  v_interval := greatest(1, least(coalesce(p_interval_count, 1), 365));

  if v_unit = 'week' and p_by_weekday is not null and cardinality(p_by_weekday) > 0 then
    select array_agg(distinct d order by d) into v_weekdays
    from unnest(p_by_weekday) as d
    where d >= 0 and d <= 6;
  else
    v_weekdays := null;
  end if;

  if v_unit = 'month' then
    v_monthday := coalesce(p_by_monthday, extract(day from p_next_due_date)::smallint);
    if v_monthday <> -1 and (v_monthday < 1 or v_monthday > 31) then
      raise exception 'Invalid day of month' using errcode = '22023';
    end if;
  else
    v_monthday := null;
  end if;

  select coalesce(array_agg(distinct trim(t) order by trim(t)), '{}'::text[]) into v_tags
  from unnest(coalesce(p_tags, '{}'::text[])) as t
  where nullif(trim(t), '') is not null;

  select * into v_existing from public.recurring_rules
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;

    update public.recurring_rules set
      kind = p_kind,
      account_id = v_account.id,
      asset = v_asset,
      amount = v_amount,
      category_id = v_category.id,
      note = trim(p_note),
      tags = v_tags,
      freq = p_freq,
      interval_unit = v_unit,
      interval_count = v_interval,
      by_weekday = v_weekdays,
      by_monthday = v_monthday,
      next_due_date = p_next_due_date,
      mode = p_mode,
      remind_days_before = greatest(0, least(coalesce(p_remind_days_before, 1), 30))::smallint,
      ends_at = p_ends_at,
      remaining_occurrences = p_remaining_occurrences,
      updated_at = p_updated_at
    where id = p_id;
  else
    insert into public.recurring_rules (
      id, user_id, kind, account_id, asset, amount, category_id, note, tags,
      freq, interval_unit, interval_count, by_weekday, by_monthday, next_due_date,
      mode, remind_days_before, ends_at, remaining_occurrences, created_at, updated_at
    )
    values (
      p_id, v_uid, p_kind, v_account.id, v_asset, v_amount, v_category.id, trim(p_note), v_tags,
      p_freq, v_unit, v_interval, v_weekdays, v_monthday, p_next_due_date,
      p_mode, greatest(0, least(coalesce(p_remind_days_before, 1), 30))::smallint,
      p_ends_at, p_remaining_occurrences, p_updated_at, p_updated_at
    );
  end if;

  return true;
end;
$$;

revoke execute on function public.upsert_recurring_rule(
  uuid, text, uuid, text, uuid, text, text[], text, text, integer, smallint[], smallint,
  date, text, smallint, date, integer, timestamptz, text
) from public, anon;
grant execute on function public.upsert_recurring_rule(
  uuid, text, uuid, text, uuid, text, text[], text, text, integer, smallint[], smallint,
  date, text, smallint, date, integer, timestamptz, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. confirm_recurring_occurrence (with optional p_asset)
-- ---------------------------------------------------------------------------

drop function public.confirm_recurring_occurrence(
  uuid, uuid, text, uuid, timestamptz, text, timestamptz, text
);

create function public.confirm_recurring_occurrence(
  p_rule_id uuid,
  p_tx_id uuid,
  p_amount text,
  p_account_id uuid,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_asset text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rule public.recurring_rules;
  v_account public.accounts;
  v_asset text;
  v_amount bigint;
  v_signed bigint;
  v_rate numeric;
  v_base bigint;
  v_note text;
  v_next_due date;
  v_remaining integer;
  v_paused timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_rule from public.recurring_rules
  where id = p_rule_id and user_id = v_uid and deleted_at is null
  for update;

  if not found then
    raise exception 'Recurring rule not found' using errcode = '22023';
  end if;

  if p_amount is null or p_amount !~ '^\d{1,18}$' or p_amount::bigint <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;

  select * into v_account from public.accounts
  where id = coalesce(p_account_id, v_rule.account_id) and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  v_asset := public.resolve_account_asset(
    v_account,
    coalesce(nullif(trim(p_asset), ''), case when v_account.id = v_rule.account_id then v_rule.asset else null end)
  );

  v_note := coalesce(nullif(trim(p_note), ''), v_rule.note);
  v_signed := case when v_rule.kind = 'expense' then -v_amount else v_amount end;
  v_rate := public.resolve_rate_to_base(v_asset, p_rate_to_base);
  v_base := public.to_base_at(v_signed, v_asset, v_rate);

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
    category_id, occurred_at, note, recurring_rule_id, source, created_at, updated_at
  )
  values (
    p_tx_id, v_uid, v_account.id, v_asset, v_rule.kind, v_signed, v_base, v_rate,
    v_rule.category_id, coalesce(p_occurred_at, now()), v_note, v_rule.id, 'recurring',
    p_updated_at, p_updated_at
  );

  if cardinality(v_rule.tags) > 0 then
    perform public.set_transaction_tags(p_tx_id, v_rule.tags, p_updated_at);
  end if;

  v_next_due := public.compute_next_due_date(
    v_rule.next_due_date, v_rule.freq, v_rule.interval_unit,
    v_rule.interval_count, v_rule.by_weekday, v_rule.by_monthday
  );
  v_remaining := case
    when v_rule.remaining_occurrences is null then null
    else greatest(0, v_rule.remaining_occurrences - 1)
  end;
  v_paused := v_rule.paused_at;
  if (v_remaining is not null and v_remaining = 0)
    or (v_rule.ends_at is not null and v_next_due > v_rule.ends_at) then
    v_paused := coalesce(v_paused, now());
  end if;

  update public.recurring_rules set
    next_due_date = v_next_due,
    last_posted_at = coalesce(p_occurred_at, now()),
    last_due_date = v_rule.next_due_date,
    occurrence_count = v_rule.occurrence_count + 1,
    remaining_occurrences = v_remaining,
    paused_at = v_paused,
    updated_at = p_updated_at
  where id = v_rule.id;

  return true;
end;
$$;

revoke execute on function public.confirm_recurring_occurrence(
  uuid, uuid, text, uuid, timestamptz, text, timestamptz, text, text
) from public, anon;
grant execute on function public.confirm_recurring_occurrence(
  uuid, uuid, text, uuid, timestamptz, text, timestamptz, text, text
) to authenticated;
