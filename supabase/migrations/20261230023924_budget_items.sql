-- Budget items (F18, F10): persisted planned transactions (expenses and incomes) that back
-- category budgets without affecting account balances or actual spending. Follows
-- docs/system-design.md 4.5 (budget_items, sync_budget_from_items, upsert_budget_items,
-- delete_budget_item).

-- ---------------------------------------------------------------------------
-- 1. budget_items
-- ---------------------------------------------------------------------------

create table public.budget_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  category_id uuid not null references public.categories (id) on delete cascade,
  amount_base bigint not null check (amount_base > 0),
  note text,
  source text not null default 'manual' check (source in ('manual', 'recurring', 'suggestion')),
  recurring_rule_id uuid references public.recurring_rules (id) on delete set null,
  occurrence_count integer check (occurrence_count is null or occurrence_count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

-- Each active recurring rule is auto-added at most once per month; soft-deleting leaves a
-- tombstone so a removed recurring item is not re-added for that month.
create unique index budget_items_user_month_recurring
  on public.budget_items (user_id, month, recurring_rule_id)
  where recurring_rule_id is not null;

create index budget_items_user_month_idx
  on public.budget_items (user_id, month)
  where deleted_at is null;

create index budget_items_user_seq
  on public.budget_items (user_id, server_seq);

create trigger budget_items_server_seq
  before insert or update on public.budget_items
  for each row execute function public.set_server_seq();

alter table public.budget_items enable row level security;

create policy "budget_items: select own" on public.budget_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "budget_items: insert own" on public.budget_items
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "budget_items: update own" on public.budget_items
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "budget_items: delete own" on public.budget_items
  for delete to authenticated using (user_id = (select auth.uid()));

-- Month and owner are fixed after creation. Category must belong to the owner, be live, and match
-- `kind` (expense or income). Archived categories cannot be newly assigned.
create function public.check_budget_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  if tg_op = 'UPDATE' and (new.month <> old.month or new.user_id <> old.user_id) then
    raise exception 'A planned item''s month and owner can''t change' using errcode = '22023';
  end if;

  select * into v_category
  from public.categories
  where id = new.category_id and user_id = new.user_id and deleted_at is null;

  if not found or v_category.kind <> new.kind then
    raise exception 'Unknown category' using errcode = '22023';
  end if;

  if (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
    and v_category.archived_at is not null then
    raise exception 'Category is archived' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_budget_item() from public, anon, authenticated;

create trigger budget_items_check
  before insert or update on public.budget_items
  for each row execute function public.check_budget_item();

-- ---------------------------------------------------------------------------
-- 2. Backfill existing live category budgets before attaching sync trigger
-- ---------------------------------------------------------------------------

insert into public.budget_items (
  user_id, month, kind, category_id, amount_base, note, source, created_at, updated_at
)
select
  user_id,
  month,
  'expense',
  category_id,
  amount_base,
  null,
  source,
  created_at,
  updated_at
from public.budgets
where category_id is not null
  and deleted_at is null
  and amount_base > 0;

-- ---------------------------------------------------------------------------
-- 3. Sync expense budget_items -> public.budgets
-- ---------------------------------------------------------------------------

create function public.recalc_category_budget(
  p_user_id uuid,
  p_month date,
  p_category_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_all_suggestion boolean;
  v_source text;
  v_now timestamptz := now();
begin
  select
    coalesce(sum(amount_base), 0)::bigint,
    coalesce(bool_and(source = 'suggestion'), false)
  into v_total, v_all_suggestion
  from public.budget_items
  where user_id = p_user_id
    and month = p_month
    and category_id = p_category_id
    and kind = 'expense'
    and deleted_at is null;

  if v_total > 0 then
    v_source := case when v_all_suggestion then 'suggestion' else 'manual' end;

    insert into public.budgets (
      user_id, month, category_id, amount_base, source, created_at, updated_at
    )
    values (
      p_user_id, p_month, p_category_id, v_total, v_source, v_now, v_now
    )
    on conflict (user_id, month, category_id) do update
      set amount_base = excluded.amount_base,
          source = excluded.source,
          deleted_at = null,
          updated_at = greatest(public.budgets.updated_at, v_now);
  else
    update public.budgets
    set deleted_at = v_now,
        updated_at = greatest(updated_at, v_now)
    where user_id = p_user_id
      and month = p_month
      and category_id = p_category_id
      and deleted_at is null;
  end if;
end;
$$;

revoke execute on function public.recalc_category_budget(uuid, date, uuid)
  from public, anon, authenticated;

create function public.sync_budget_from_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.kind = 'expense' then
    if tg_op = 'DELETE'
      or new.kind <> 'expense'
      or new.category_id is distinct from old.category_id then
      perform public.recalc_category_budget(old.user_id, old.month, old.category_id);
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.kind = 'expense' then
    perform public.recalc_category_budget(new.user_id, new.month, new.category_id);
  end if;

  return null;
end;
$$;

revoke execute on function public.sync_budget_from_items() from public, anon, authenticated;

create trigger budget_items_sync_budget
  after insert or update or delete on public.budget_items
  for each row execute function public.sync_budget_from_items();

-- ---------------------------------------------------------------------------
-- 4. RPCs (security invoker; money passed as text per T1)
-- ---------------------------------------------------------------------------

-- Upserts one or more planned items for a month. Checks `id` first so edits and Undo restores
-- work on any item (including recurring overrides). For new inserts with a `recurring_rule_id`,
-- skips if a row (live or soft-deleted tombstone) already exists for `(user_id, month,
-- recurring_rule_id)` so recurring auto-sync is idempotent.
create function public.upsert_budget_items(
  p_month date,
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
  v_item jsonb;
  v_id uuid;
  v_kind text;
  v_category uuid;
  v_amount text;
  v_amount_num bigint;
  v_note text;
  v_source text;
  v_recurring_id uuid;
  v_occ_count integer;
  v_existing public.budget_items;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Invalid month' using errcode = '22023';
  end if;
  if p_updated_at is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid budget items' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_id := nullif(v_item ->> 'id', '')::uuid;
    v_kind := coalesce(v_item ->> 'kind', 'expense');
    v_category := nullif(v_item ->> 'category_id', '')::uuid;
    v_amount := v_item ->> 'amount';
    v_note := nullif(trim(coalesce(v_item ->> 'note', '')), '');
    v_source := coalesce(v_item ->> 'source', 'manual');
    v_recurring_id := nullif(v_item ->> 'recurring_rule_id', '')::uuid;
    v_occ_count := nullif(v_item ->> 'occurrence_count', '')::integer;

    if v_kind not in ('expense', 'income') then
      raise exception 'Invalid kind' using errcode = '22023';
    end if;
    if v_source not in ('manual', 'recurring', 'suggestion') then
      raise exception 'Invalid source' using errcode = '22023';
    end if;
    if v_category is null then
      raise exception 'Category required' using errcode = '22023';
    end if;
    if v_amount is null or v_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid amount' using errcode = '22023';
    end if;
    v_amount_num := v_amount::bigint;
    if v_amount_num <= 0 then
      raise exception 'Amount must be positive' using errcode = '22023';
    end if;

    if v_id is not null then
      select * into v_existing
      from public.budget_items
      where id = v_id and user_id = v_uid
      for update;

      if found then
        if v_existing.updated_at < p_updated_at then
          update public.budget_items
          set kind = v_kind,
              category_id = v_category,
              amount_base = v_amount_num,
              note = v_note,
              source = v_source,
              occurrence_count = v_occ_count,
              deleted_at = null,
              updated_at = p_updated_at
          where id = v_existing.id;
        end if;
        continue;
      end if;
    end if;

    if v_recurring_id is not null then
      perform 1
      from public.budget_items
      where user_id = v_uid
        and month = p_month
        and recurring_rule_id = v_recurring_id;
      if found then
        continue;
      end if;
    end if;

    insert into public.budget_items (
      id, user_id, month, kind, category_id, amount_base, note, source,
      recurring_rule_id, occurrence_count, created_at, updated_at
    )
    values (
      coalesce(v_id, gen_random_uuid()),
      v_uid,
      p_month,
      v_kind,
      v_category,
      v_amount_num,
      v_note,
      v_source,
      v_recurring_id,
      v_occ_count,
      p_updated_at,
      p_updated_at
    );
  end loop;
end;
$$;

revoke execute on function public.upsert_budget_items(date, jsonb, timestamptz) from public, anon;
grant execute on function public.upsert_budget_items(date, jsonb, timestamptz) to authenticated;

-- Soft-deletes a planned item (last write wins). Trigger recalculates/soft-deletes `budgets`.
create function public.delete_budget_item(p_id uuid, p_updated_at timestamptz)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with changed as (
    update public.budget_items
    set deleted_at = p_updated_at,
        updated_at = p_updated_at
    where id = p_id
      and user_id = (select auth.uid())
      and deleted_at is null
      and updated_at < p_updated_at
    returning 1
  )
  select exists (select 1 from changed);
$$;

revoke execute on function public.delete_budget_item(uuid, timestamptz) from public, anon;
grant execute on function public.delete_budget_item(uuid, timestamptz) to authenticated;
