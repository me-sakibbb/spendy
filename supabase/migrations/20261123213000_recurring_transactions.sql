-- Recurring transactions & bills (F10).
-- Follows docs/system-design.md sections 4.4, 4.6, 7, 8 and 11.
-- Tables: recurring_rules, recurring_reminder_log, transactions.recurring_rule_id.
-- RPCs: upsert_recurring_rule, delete_recurring_rule, restore_recurring_rule,
--       set_recurring_rule_paused, confirm_recurring_occurrence, skip_recurring_occurrence.
-- Background job: process_due_recurring_rules() scheduled every 15 minutes via pg_cron.

-- ---------------------------------------------------------------------------
-- 1. recurring_rules
-- ---------------------------------------------------------------------------

create table public.recurring_rules (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('expense', 'income')),
  account_id uuid not null references public.accounts(id),
  asset text not null references public.assets(code),
  amount bigint not null check (amount > 0),
  category_id uuid not null references public.categories(id),
  note text not null check (length(trim(note)) > 0),
  tags text[] not null default '{}',
  freq text not null check (freq in ('daily', 'weekly', 'monthly', 'yearly', 'custom')),
  interval_unit text not null default 'month' check (interval_unit in ('day', 'week', 'month', 'year')),
  interval_count integer not null default 1 check (interval_count >= 1 and interval_count <= 365),
  by_weekday smallint[],
  by_monthday smallint check (
    by_monthday is null or by_monthday = -1 or (by_monthday >= 1 and by_monthday <= 31)
  ),
  next_due_date date not null,
  mode text not null default 'confirm' check (mode in ('confirm', 'auto')),
  remind_days_before smallint not null default 1 check (
    remind_days_before >= 0 and remind_days_before <= 30
  ),
  ends_at date,
  remaining_occurrences integer check (remaining_occurrences is null or remaining_occurrences >= 0),
  paused_at timestamptz,
  last_posted_at timestamptz,
  last_due_date date,
  occurrence_count integer not null default 0 check (occurrence_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create trigger recurring_rules_server_seq
  before insert or update on public.recurring_rules
  for each row execute function public.set_server_seq();

create index recurring_rules_user_due_idx
  on public.recurring_rules (user_id, next_due_date)
  where deleted_at is null and paused_at is null;

create index recurring_rules_user_seq_idx
  on public.recurring_rules (user_id, server_seq);

alter table public.recurring_rules enable row level security;

create policy recurring_rules_select on public.recurring_rules
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy recurring_rules_insert on public.recurring_rules
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy recurring_rules_update on public.recurring_rules
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy recurring_rules_delete on public.recurring_rules
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. recurring_reminder_log (idempotent push queue for F10, drained with F20)
-- ---------------------------------------------------------------------------

create table public.recurring_reminder_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recurring_rule_id uuid not null references public.recurring_rules(id) on delete cascade,
  kind text not null check (kind in ('due_soon', 'due_today', 'overdue', 'auto_posted')),
  due_date date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (recurring_rule_id, kind, due_date)
);

create index recurring_reminder_log_unsent_idx
  on public.recurring_reminder_log (created_at)
  where sent_at is null;

alter table public.recurring_reminder_log enable row level security;

create policy recurring_reminder_log_select on public.recurring_reminder_log
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Link ledger rows to recurring rules
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column if not exists recurring_rule_id uuid references public.recurring_rules(id);

create index if not exists transactions_user_recurring_idx
  on public.transactions (user_id, recurring_rule_id)
  where deleted_at is null and recurring_rule_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Pure SQL schedule calculation (mirrors packages/core/src/recurring.ts)
-- ---------------------------------------------------------------------------

create or replace function public.compute_next_due_date(
  p_current date,
  p_freq text,
  p_unit text,
  p_interval integer,
  p_by_weekday smallint[] default null,
  p_by_monthday smallint default null
)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_unit text;
  v_interval integer := greatest(coalesce(p_interval, 1), 1);
  v_curr_dow integer;
  v_next_dow integer;
  v_min_dow integer;
  v_target_first date;
  v_last_day integer;
  v_day integer;
  v_target_year integer;
  v_target_month integer;
begin
  v_unit := case p_freq
    when 'daily' then 'day'
    when 'weekly' then 'week'
    when 'monthly' then 'month'
    when 'yearly' then 'year'
    else coalesce(p_unit, 'month')
  end;

  if v_unit = 'day' then
    return p_current + v_interval;
  end if;

  if v_unit = 'week' then
    if p_by_weekday is not null and cardinality(p_by_weekday) > 0 then
      v_curr_dow := extract(dow from p_current)::integer;
      select min(d) into v_next_dow
      from unnest(p_by_weekday) as d
      where d >= 0 and d <= 6 and d > v_curr_dow;

      if v_next_dow is not null then
        return p_current + (v_next_dow - v_curr_dow);
      end if;

      select min(d) into v_min_dow
      from unnest(p_by_weekday) as d
      where d >= 0 and d <= 6;

      if v_min_dow is not null then
        -- Jump to Sunday of (current week + v_interval weeks), then add v_min_dow.
        return (p_current - v_curr_dow) + (v_interval * 7) + v_min_dow;
      end if;
    end if;
    return p_current + (v_interval * 7);
  end if;

  if v_unit = 'month' then
    v_target_first := (date_trunc('month', p_current)::date + make_interval(months => v_interval))::date;
    v_last_day := extract(day from (date_trunc('month', v_target_first) + interval '1 month - 1 day'))::integer;
    if p_by_monthday = -1 then
      v_day := v_last_day;
    else
      v_day := least(coalesce(p_by_monthday::integer, extract(day from p_current)::integer), v_last_day);
    end if;
    return make_date(
      extract(year from v_target_first)::integer,
      extract(month from v_target_first)::integer,
      v_day
    );
  end if;

  -- yearly
  v_target_year := extract(year from p_current)::integer + v_interval;
  v_target_month := extract(month from p_current)::integer;
  v_last_day := extract(day from (make_date(v_target_year, v_target_month, 1) + interval '1 month - 1 day'))::integer;
  v_day := least(extract(day from p_current)::integer, v_last_day);
  return make_date(v_target_year, v_target_month, v_day);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Client RPCs (security invoker, LWW on updated_at)
-- ---------------------------------------------------------------------------

create or replace function public.upsert_recurring_rule(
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
  p_updated_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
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
      asset = v_account.asset,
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
      p_id, v_uid, p_kind, v_account.id, v_account.asset, v_amount, v_category.id, trim(p_note), v_tags,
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
  date, text, smallint, date, integer, timestamptz
) from public, anon;
grant execute on function public.upsert_recurring_rule(
  uuid, text, uuid, text, uuid, text, text[], text, text, integer, smallint[], smallint,
  date, text, smallint, date, integer, timestamptz
) to authenticated;

create or replace function public.delete_recurring_rule(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.recurring_rules;
begin
  select * into v_existing from public.recurring_rules
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_existing.deleted_at is not null or v_existing.updated_at >= p_updated_at then
    return false;
  end if;

  update public.recurring_rules
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where id = p_id;

  return true;
end;
$$;

revoke execute on function public.delete_recurring_rule(uuid, timestamptz) from public, anon;
grant execute on function public.delete_recurring_rule(uuid, timestamptz) to authenticated;

create or replace function public.restore_recurring_rule(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.recurring_rules;
begin
  select * into v_existing from public.recurring_rules
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_existing.deleted_at is null or v_existing.updated_at >= p_updated_at then
    return false;
  end if;

  update public.recurring_rules
  set deleted_at = null, updated_at = p_updated_at
  where id = p_id;

  return true;
end;
$$;

revoke execute on function public.restore_recurring_rule(uuid, timestamptz) from public, anon;
grant execute on function public.restore_recurring_rule(uuid, timestamptz) to authenticated;

create or replace function public.set_recurring_rule_paused(
  p_id uuid,
  p_paused boolean,
  p_updated_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.recurring_rules;
begin
  select * into v_existing from public.recurring_rules
  where id = p_id and user_id = v_uid and deleted_at is null
  for update;

  if not found or v_existing.updated_at >= p_updated_at then
    return false;
  end if;

  update public.recurring_rules
  set paused_at = case when p_paused then p_updated_at else null end,
      updated_at = p_updated_at
  where id = p_id;

  return true;
end;
$$;

revoke execute on function public.set_recurring_rule_paused(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.set_recurring_rule_paused(uuid, boolean, timestamptz) to authenticated;

create or replace function public.confirm_recurring_occurrence(
  p_rule_id uuid,
  p_tx_id uuid,
  p_amount text,
  p_account_id uuid,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_rate_to_base text default null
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

  v_note := coalesce(nullif(trim(p_note), ''), v_rule.note);
  v_signed := case when v_rule.kind = 'expense' then -v_amount else v_amount end;
  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);
  v_base := public.to_base_at(v_signed, v_account.asset, v_rate);

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
    category_id, occurred_at, note, recurring_rule_id, source, created_at, updated_at
  )
  values (
    p_tx_id, v_uid, v_account.id, v_account.asset, v_rule.kind, v_signed, v_base, v_rate,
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
    v_paused := p_updated_at;
  end if;

  update public.recurring_rules set
    last_due_date = v_rule.next_due_date,
    last_posted_at = p_updated_at,
    occurrence_count = v_rule.occurrence_count + 1,
    remaining_occurrences = v_remaining,
    next_due_date = v_next_due,
    paused_at = v_paused,
    updated_at = p_updated_at
  where id = v_rule.id;

  return true;
end;
$$;

revoke execute on function public.confirm_recurring_occurrence(
  uuid, uuid, text, uuid, timestamptz, text, timestamptz, text
) from public, anon;
grant execute on function public.confirm_recurring_occurrence(
  uuid, uuid, text, uuid, timestamptz, text, timestamptz, text
) to authenticated;

create or replace function public.skip_recurring_occurrence(
  p_rule_id uuid,
  p_updated_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rule public.recurring_rules;
  v_next_due date;
  v_remaining integer;
  v_paused timestamptz;
begin
  select * into v_rule from public.recurring_rules
  where id = p_rule_id and user_id = v_uid and deleted_at is null
  for update;

  if not found or v_rule.updated_at >= p_updated_at then
    return false;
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
    v_paused := p_updated_at;
  end if;

  update public.recurring_rules set
    last_due_date = v_rule.next_due_date,
    remaining_occurrences = v_remaining,
    next_due_date = v_next_due,
    paused_at = v_paused,
    updated_at = p_updated_at
  where id = v_rule.id;

  return true;
end;
$$;

revoke execute on function public.skip_recurring_occurrence(uuid, timestamptz) from public, anon;
grant execute on function public.skip_recurring_occurrence(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Background job: auto-post due rules + queue reminders (every 15 min)
-- ---------------------------------------------------------------------------

create or replace function public.process_due_recurring_rules()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Dhaka')::date;
  v_rule public.recurring_rules;
  v_account public.accounts;
  v_category public.categories;
  v_tx_id uuid;
  v_signed bigint;
  v_rate numeric;
  v_base bigint;
  v_next_due date;
  v_remaining integer;
  v_paused timestamptz;
  v_tag_name text;
  v_tag_id uuid;
  v_posted integer := 0;
begin
  -- 1. Auto-post due rules
  for v_rule in
    select * from public.recurring_rules
    where deleted_at is null
      and paused_at is null
      and mode = 'auto'
      and next_due_date <= v_today
      and (last_due_date is null or last_due_date < next_due_date)
    order by next_due_date asc
    limit 200
    for update skip locked
  loop
    select * into v_account from public.accounts
    where id = v_rule.account_id and user_id = v_rule.user_id and deleted_at is null and archived_at is null;

    select * into v_category from public.categories
    where id = v_rule.category_id and user_id = v_rule.user_id and deleted_at is null;

    if v_account.id is null or v_category.id is null then
      -- Pause safely if the linked account or category is gone/archived.
      update public.recurring_rules
      set paused_at = v_now, updated_at = v_now
      where id = v_rule.id;
      continue;
    end if;

    v_tx_id := gen_random_uuid();
    v_signed := case when v_rule.kind = 'expense' then -v_rule.amount else v_rule.amount end;
    v_rate := public.resolve_rate_to_base(v_account.asset, null);
    v_base := public.to_base_at(v_signed, v_account.asset, v_rate);

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, recurring_rule_id, source, created_at, updated_at
    )
    values (
      v_tx_id, v_rule.user_id, v_account.id, v_account.asset, v_rule.kind, v_signed, v_base, v_rate,
      v_category.id, v_now, v_rule.note, v_rule.id, 'recurring', v_now, v_now
    );

    -- Attach rule tags directly (without auth.uid())
    if cardinality(v_rule.tags) > 0 then
      foreach v_tag_name in array v_rule.tags loop
        select id into v_tag_id from public.tags
        where user_id = v_rule.user_id and lower(name) = lower(v_tag_name) and deleted_at is null
        limit 1;

        if v_tag_id is null then
          v_tag_id := gen_random_uuid();
          insert into public.tags (id, user_id, name, created_at, updated_at)
          values (v_tag_id, v_rule.user_id, v_tag_name, v_now, v_now);
        end if;

        insert into public.transaction_tags (transaction_id, tag_id, user_id, created_at, updated_at)
        values (v_tx_id, v_tag_id, v_rule.user_id, v_now, v_now)
        on conflict (transaction_id, tag_id) do update set deleted_at = null, updated_at = v_now;
      end loop;
    end if;

    v_next_due := public.compute_next_due_date(
      v_rule.next_due_date, v_rule.freq, v_rule.interval_unit,
      v_rule.interval_count, v_rule.by_weekday, v_rule.by_monthday
    );
    v_remaining := case
      when v_rule.remaining_occurrences is null then null
      else greatest(0, v_rule.remaining_occurrences - 1)
    end;
    v_paused := null;
    if (v_remaining is not null and v_remaining = 0)
      or (v_rule.ends_at is not null and v_next_due > v_rule.ends_at) then
      v_paused := v_now;
    end if;

    update public.recurring_rules set
      last_due_date = v_rule.next_due_date,
      last_posted_at = v_now,
      occurrence_count = v_rule.occurrence_count + 1,
      remaining_occurrences = v_remaining,
      next_due_date = v_next_due,
      paused_at = v_paused,
      updated_at = v_now
    where id = v_rule.id;

    insert into public.recurring_reminder_log (user_id, recurring_rule_id, kind, due_date)
    values (v_rule.user_id, v_rule.id, 'auto_posted', v_rule.next_due_date)
    on conflict (recurring_rule_id, kind, due_date) do nothing;

    v_posted := v_posted + 1;
  end loop;

  -- 2. Queue idempotent reminder rows for upcoming / due / overdue confirm rules
  insert into public.recurring_reminder_log (user_id, recurring_rule_id, kind, due_date)
  select
    r.user_id,
    r.id,
    case
      when r.next_due_date < v_today then 'overdue'
      when r.next_due_date = v_today then 'due_today'
      else 'due_soon'
    end,
    r.next_due_date
  from public.recurring_rules r
  where r.deleted_at is null
    and r.paused_at is null
    and r.mode = 'confirm'
    and r.next_due_date <= v_today + r.remind_days_before
  on conflict (recurring_rule_id, kind, due_date) do nothing;

  return v_posted;
end;
$$;

revoke execute on function public.process_due_recurring_rules() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('process-recurring-rules')
    where exists (select 1 from cron.job where jobname = 'process-recurring-rules');

    perform cron.schedule(
      'process-recurring-rules',
      '*/15 * * * *',
      'select public.process_due_recurring_rules()'
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Update list_transactions to expose recurring_rule_id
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
  group_kind text,
  loan_id uuid,
  recurring_rule_id uuid,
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
    t.source, t.updated_at, t.group_id, owner.kind, t.loan_id, t.recurring_rule_id,
    peer.account_id, peer.asset, peer.amount::text,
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
  left join lateral (
    select o.kind
    from public.transactions o
    where t.kind = 'fee'
      and t.group_id is not null
      and o.user_id = t.user_id
      and o.group_id = t.group_id
      and o.deleted_at is null
      and o.kind <> 'fee'
    order by o.kind in ('expense', 'transfer_out', 'trade_out', 'loan_out', 'repay_out') desc
    limit 1
  ) owner on true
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

-- ---------------------------------------------------------------------------
-- 8. Update reset_user_data() to wipe recurring tables too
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
