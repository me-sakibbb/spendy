-- Budgets (F18-F22). Follows docs/system-design.md 4.5 (budgets, rollover decisions, alert log)
-- and 4.8 (daily/monthly totals kept by triggers, so budget and report reads never scan the
-- ledger). Push delivery of alerts (F20) comes later; this migration only queues them.

-- ---------------------------------------------------------------------------
-- Aggregates (4.8). One row per user, Dhaka day/month, category and kind. `total_base` is the
-- signed sum of live rows' `base_amount` (expenses and fees negative). Only kinds that count in
-- spending/income reports and carry a category: expense, income, fee. Written only by triggers.
-- ---------------------------------------------------------------------------

create table public.daily_totals (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  category_id uuid not null references public.categories (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income', 'fee')),
  total_base bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day, category_id, kind)
);

create table public.monthly_totals (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  category_id uuid not null references public.categories (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income', 'fee')),
  total_base bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, month, category_id, kind)
);

alter table public.daily_totals enable row level security;
alter table public.monthly_totals enable row level security;

create policy "daily_totals: select own" on public.daily_totals
  for select to authenticated using (user_id = (select auth.uid()));
create policy "monthly_totals: select own" on public.monthly_totals
  for select to authenticated using (user_id = (select auth.uid()));

-- The Dhaka calendar day and month (1st) an instant falls on.
create function public.dhaka_day(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone 'Asia/Dhaka')::date;
$$;

create function public.dhaka_month(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', (p_at at time zone 'Asia/Dhaka'))::date;
$$;

-- Adds `p_delta` to the day and month totals of one category and kind.
create function public.bump_totals(
  p_user_id uuid,
  p_at timestamptz,
  p_category_id uuid,
  p_kind text,
  p_delta bigint
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.daily_totals as t (user_id, day, category_id, kind, total_base)
  values (p_user_id, public.dhaka_day(p_at), p_category_id, p_kind, p_delta)
  on conflict (user_id, day, category_id, kind) do update
    set total_base = t.total_base + excluded.total_base, updated_at = now();

  insert into public.monthly_totals as t (user_id, month, category_id, kind, total_base)
  values (p_user_id, public.dhaka_month(p_at), p_category_id, p_kind, p_delta)
  on conflict (user_id, month, category_id, kind) do update
    set total_base = t.total_base + excluded.total_base, updated_at = now();
$$;

revoke execute on function public.bump_totals(uuid, timestamptz, uuid, text, bigint)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- budgets (4.5): per user, month and category (null = overall). Effective limit is
-- amount_base + rollover_base; rollover_base comes only from accepted rollover decisions (F21).
-- ---------------------------------------------------------------------------

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  category_id uuid references public.categories (id) on delete cascade,
  amount_base bigint not null check (amount_base >= 0),
  rollover_base bigint not null default 0,
  source text not null default 'manual' check (source in ('manual', 'suggestion')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

-- One row per key, deleted or not: setting a removed budget again revives its row (and keeps its
-- accepted rollover).
create unique index budgets_user_month_category on public.budgets (user_id, month, category_id)
  nulls not distinct;
create index budgets_user_seq on public.budgets (user_id, server_seq);

create trigger budgets_server_seq
  before insert or update on public.budgets
  for each row execute function public.set_server_seq();

alter table public.budgets enable row level security;

create policy "budgets: select own" on public.budgets
  for select to authenticated using (user_id = (select auth.uid()));
create policy "budgets: insert own" on public.budgets
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "budgets: update own" on public.budgets
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "budgets: delete own" on public.budgets
  for delete to authenticated using (user_id = (select auth.uid()));

-- Month and category are fixed after creation. A category budget needs one of the owner's live
-- expense categories; new budgets can't use an archived one.
create function public.check_budget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  if tg_op = 'UPDATE' and (new.month <> old.month
    or new.category_id is distinct from old.category_id
    or new.user_id <> old.user_id) then
    raise exception 'A budget''s month and category can''t change' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' and new.category_id is not null then
    select * into v_category from public.categories
    where id = new.category_id and user_id = new.user_id and deleted_at is null;
    if not found or v_category.kind <> 'expense' then
      raise exception 'Unknown category' using errcode = '22023';
    end if;
    if v_category.archived_at is not null then
      raise exception 'Category is archived' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.check_budget() from public, anon, authenticated;

create trigger budgets_check
  before insert or update on public.budgets
  for each row execute function public.check_budget();

-- ---------------------------------------------------------------------------
-- rollover_decisions (4.5, F21): one per user, finished month and budget key. Nothing rolls over
-- without an accepted decision; `amount_base` is the signed leftover (negative = overspend).
-- ---------------------------------------------------------------------------

create table public.rollover_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_month date not null check (extract(day from from_month) = 1),
  category_id uuid references public.categories (id) on delete cascade,
  amount_base bigint not null,
  accepted boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create unique index rollover_decisions_key
  on public.rollover_decisions (user_id, from_month, category_id) nulls not distinct;
create index rollover_decisions_user_seq on public.rollover_decisions (user_id, server_seq);

create trigger rollover_decisions_server_seq
  before insert or update on public.rollover_decisions
  for each row execute function public.set_server_seq();

alter table public.rollover_decisions enable row level security;

create policy "rollover_decisions: select own" on public.rollover_decisions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "rollover_decisions: insert own" on public.rollover_decisions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "rollover_decisions: update own" on public.rollover_decisions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "rollover_decisions: delete own" on public.rollover_decisions
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- budget_alert_log (4.5, F20): each budget's 80% and 100% crossing is queued once. The push
-- job (later) sends rows with `sent_at` null and stamps them. Written only by the server.
-- ---------------------------------------------------------------------------

create table public.budget_alert_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  budget_id uuid not null references public.budgets (id) on delete cascade,
  threshold integer not null check (threshold in (80, 100)),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (budget_id, threshold)
);

create index budget_alert_log_unsent on public.budget_alert_log (created_at) where sent_at is null;

alter table public.budget_alert_log enable row level security;

create policy "budget_alert_log: select own" on public.budget_alert_log
  for select to authenticated using (user_id = (select auth.uid()));

-- Spending (expenses + fees, positive BDT poisha) against one budget key in a month: the
-- category and its subcategories, or everything for the overall budget (null). Runs as the
-- caller, so RLS limits it to the caller's own totals.
create function public.budget_spent(p_user_id uuid, p_month date, p_category_id uuid)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(-sum(m.total_base), 0)::bigint
  from public.monthly_totals m
  left join public.categories c on c.id = m.category_id
  where m.user_id = p_user_id
    and m.month = p_month
    and m.kind in ('expense', 'fee')
    and (p_category_id is null or m.category_id = p_category_id or c.parent_id = p_category_id);
$$;

revoke execute on function public.budget_spent(uuid, date, uuid) from public, anon;
grant execute on function public.budget_spent(uuid, date, uuid) to authenticated;

-- Queues 80%/100% alerts for the current month's budgets that spending in `p_category_id` counts
-- toward: that category's, its parent's and the overall budget (null: the overall only).
create function public.queue_budget_alerts(p_user_id uuid, p_category_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.budget_alert_log (user_id, budget_id, threshold)
  select b.user_id, b.id, th.threshold
  from public.budgets b
  cross join lateral (
    select public.budget_spent(b.user_id, b.month, b.category_id) as spent
  ) s
  cross join (values (80), (100)) as th (threshold)
  where b.user_id = p_user_id
    and b.month = public.dhaka_month(now())
    and b.deleted_at is null
    and (
      b.category_id is null
      or b.category_id = p_category_id
      or b.category_id = (select c.parent_id from public.categories c where c.id = p_category_id)
    )
    and b.amount_base + b.rollover_base > 0
    and s.spent * 100 >= (b.amount_base + b.rollover_base) * th.threshold
  on conflict (budget_id, threshold) do nothing;
$$;

revoke execute on function public.queue_budget_alerts(uuid, uuid) from public, anon, authenticated;

-- Keeps the totals equal to the live ledger (insert, update, soft delete, restore, hard
-- delete), then queues budget alerts when this month's spending grew.
create function public.apply_transaction_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_counts_old boolean := tg_op in ('UPDATE', 'DELETE')
    and old.deleted_at is null and old.kind in ('expense', 'income', 'fee');
  v_counts_new boolean := tg_op in ('INSERT', 'UPDATE')
    and new.deleted_at is null and new.kind in ('expense', 'income', 'fee');
begin
  if tg_op = 'UPDATE' and v_counts_old = v_counts_new
    and (not v_counts_new or (
      old.kind = new.kind
      and old.category_id = new.category_id
      and old.base_amount = new.base_amount
      and public.dhaka_day(old.occurred_at) = public.dhaka_day(new.occurred_at)
    )) then
    return null;
  end if;

  if v_counts_old then
    perform public.bump_totals(
      old.user_id, old.occurred_at, old.category_id, old.kind, -old.base_amount
    );
  end if;
  if v_counts_new then
    perform public.bump_totals(
      new.user_id, new.occurred_at, new.category_id, new.kind, new.base_amount
    );
    if new.kind in ('expense', 'fee')
      and public.dhaka_month(new.occurred_at) = public.dhaka_month(now()) then
      perform public.queue_budget_alerts(new.user_id, new.category_id);
    end if;
  end if;
  return null;
end;
$$;

revoke execute on function public.apply_transaction_totals() from public, anon, authenticated;

create trigger transactions_apply_totals
  after insert or update or delete on public.transactions
  for each row execute function public.apply_transaction_totals();

-- A new, raised or revived budget of the current month can already be past a threshold.
create function public.queue_budget_alerts_on_budget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null and new.month = public.dhaka_month(now()) then
    perform public.queue_budget_alerts(new.user_id, new.category_id);
  end if;
  return null;
end;
$$;

revoke execute on function public.queue_budget_alerts_on_budget() from public, anon, authenticated;

create trigger budgets_queue_alerts
  after insert or update of amount_base, rollover_base, deleted_at on public.budgets
  for each row execute function public.queue_budget_alerts_on_budget();

-- Backfill from the existing ledger.
insert into public.daily_totals (user_id, day, category_id, kind, total_base)
select user_id, public.dhaka_day(occurred_at), category_id, kind, sum(base_amount)
from public.transactions
where deleted_at is null and kind in ('expense', 'income', 'fee') and category_id is not null
group by 1, 2, 3, 4;

insert into public.monthly_totals (user_id, month, category_id, kind, total_base)
select user_id, public.dhaka_month(occurred_at), category_id, kind, sum(base_amount)
from public.transactions
where deleted_at is null and kind in ('expense', 'income', 'fee') and category_id is not null
group by 1, 2, 3, 4;

-- ---------------------------------------------------------------------------
-- Budget RPCs. Run as the caller, so RLS applies. Money is passed as text (T1).
-- ---------------------------------------------------------------------------

-- Sets one or more budgets of a month (manual, copied from last month, or accepted
-- suggestions, F18/F22): `p_items` is `[{id, category_id | null, amount, source}]` with
-- `amount` in unsigned BDT poisha. A removed budget is revived. Ids are used on insert only.
-- Last write wins per row on `updated_at`.
create function public.upsert_budgets(p_month date, p_items jsonb, p_updated_at timestamptz)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_item jsonb;
  v_category uuid;
  v_amount text;
  v_source text;
  v_existing public.budgets;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Invalid month' using errcode = '22023';
  end if;
  if p_updated_at is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid budgets' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_category := nullif(v_item ->> 'category_id', '')::uuid;
    v_amount := v_item ->> 'amount';
    v_source := coalesce(v_item ->> 'source', 'manual');
    if v_amount is null or v_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid amount' using errcode = '22023';
    end if;

    select * into v_existing from public.budgets
    where user_id = v_uid and month = p_month and category_id is not distinct from v_category
    for update;

    if found then
      if v_existing.updated_at < p_updated_at then
        update public.budgets
        set amount_base = v_amount::bigint,
            source = v_source,
            deleted_at = null,
            updated_at = p_updated_at
        where id = v_existing.id;
      end if;
    else
      insert into public.budgets (id, user_id, month, category_id, amount_base, source,
        created_at, updated_at)
      values (
        coalesce(nullif(v_item ->> 'id', '')::uuid, gen_random_uuid()),
        v_uid, p_month, v_category, v_amount::bigint, v_source, p_updated_at, p_updated_at
      );
    end if;

  end loop;
end;
$$;

revoke execute on function public.upsert_budgets(date, jsonb, timestamptz) from public, anon;
grant execute on function public.upsert_budgets(date, jsonb, timestamptz) to authenticated;

-- Removes a budget (soft delete). Returns false when it's already removed or has a newer edit.
create function public.delete_budget(p_id uuid, p_updated_at timestamptz)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with changed as (
    update public.budgets
    set deleted_at = p_updated_at, updated_at = p_updated_at
    where id = p_id
      and user_id = (select auth.uid())
      and deleted_at is null
      and updated_at < p_updated_at
    returning 1
  )
  select exists (select 1 from changed);
$$;

revoke execute on function public.delete_budget(uuid, timestamptz) from public, anon;
grant execute on function public.delete_budget(uuid, timestamptz) to authenticated;

-- Month-end rollover (F21): `p_items` is `[{category_id | null, accepted}]` for budgets of
-- `p_from_month`. The leftover (limit − spending, negative when overspent) is computed here, not
-- trusted from the client. An accepted item sets the next month's matching budget's
-- rollover_base, which must exist. Each key is decided once; repeats are ignored.
create function public.decide_rollovers(
  p_from_month date,
  p_items jsonb,
  p_updated_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_to_month date := (p_from_month + interval '1 month')::date;
  v_item jsonb;
  v_category uuid;
  v_accepted boolean;
  v_budget public.budgets;
  v_leftover bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_from_month is null or extract(day from p_from_month) <> 1
    or p_from_month >= public.dhaka_month(now()) then
    raise exception 'Only a finished month can roll over' using errcode = '22023';
  end if;
  if p_updated_at is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid rollover' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_category := nullif(v_item ->> 'category_id', '')::uuid;
    v_accepted := coalesce((v_item ->> 'accepted')::boolean, false);

    perform 1 from public.rollover_decisions
    where user_id = v_uid and from_month = p_from_month
      and category_id is not distinct from v_category;
    if found then
      continue;
    end if;

    select * into v_budget from public.budgets
    where user_id = v_uid and month = p_from_month
      and category_id is not distinct from v_category and deleted_at is null;
    if not found then
      raise exception 'No budget to roll over' using errcode = '22023';
    end if;
    v_leftover := v_budget.amount_base + v_budget.rollover_base
      - public.budget_spent(v_uid, p_from_month, v_category);

    if v_accepted then
      update public.budgets
      set rollover_base = v_leftover, updated_at = greatest(updated_at, p_updated_at)
      where user_id = v_uid and month = v_to_month
        and category_id is not distinct from v_category and deleted_at is null;
      if not found then
        raise exception 'Set this month''s budget before carrying over' using errcode = '22023';
      end if;
    end if;

    insert into public.rollover_decisions (user_id, from_month, category_id, amount_base,
      accepted, created_at, updated_at)
    values (v_uid, p_from_month, v_category, v_leftover, v_accepted, p_updated_at, p_updated_at);
  end loop;
end;
$$;

revoke execute on function public.decide_rollovers(date, jsonb, timestamptz) from public, anon;
grant execute on function public.decide_rollovers(date, jsonb, timestamptz) to authenticated;
