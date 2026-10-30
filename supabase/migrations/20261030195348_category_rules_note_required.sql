-- Auto category (F15, on-device part) and the mandatory note on expense/income (F8).
-- Follows docs/system-design.md 4.4 ("Ledger writes") and 4.7.

-- ---------------------------------------------------------------------------
-- category_rules (4.7): note keywords the user has filed under a category. The device matches
-- a new note's keywords against these first, then category names and built-in keywords.
-- ---------------------------------------------------------------------------

create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- One lowercased keyword from a note (see noteKeywords in packages/core).
  pattern text not null check (char_length(pattern) between 2 and 40),
  category_id uuid not null references public.categories (id) on delete cascade,
  -- Times in a row this keyword was saved under this category; resets when it changes.
  hits integer not null default 1 check (hits > 0),
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create unique index category_rules_user_pattern on public.category_rules (user_id, pattern)
  where deleted_at is null;
create index category_rules_user_seq on public.category_rules (user_id, server_seq);
create index category_rules_category on public.category_rules (category_id);

create trigger category_rules_server_seq
  before insert or update on public.category_rules
  for each row execute function public.set_server_seq();

alter table public.category_rules enable row level security;

-- Rules may only point at the caller's own categories.
create policy "category_rules: select own" on public.category_rules
  for select to authenticated using (user_id = (select auth.uid()));
create policy "category_rules: insert own" on public.category_rules
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.categories c
                where c.id = category_id and c.user_id = (select auth.uid()))
  );
create policy "category_rules: update own" on public.category_rules
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.categories c
                where c.id = category_id and c.user_id = (select auth.uid()))
  );
create policy "category_rules: delete own" on public.category_rules
  for delete to authenticated using (user_id = (select auth.uid()));

-- Files up to 10 note keywords under a category after a save. A keyword already under the
-- same category gains a hit; under another category it moves and restarts at one hit.
create function public.learn_category_rules(
  p_patterns text[],
  p_category_id uuid,
  p_used_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.categories
    where id = p_category_id and user_id = v_uid and deleted_at is null
  ) then
    raise exception 'Unknown category' using errcode = '22023';
  end if;

  insert into public.category_rules as r (
    user_id, pattern, category_id, hits, last_used_at, created_at, updated_at
  )
  select v_uid, p, p_category_id, 1, p_used_at, p_used_at, p_used_at
  from (
    select distinct lower(trim(x)) as p from unnest(coalesce(p_patterns, '{}')) x
  ) patterns
  where char_length(p) between 2 and 40
  limit 10
  on conflict (user_id, pattern) where deleted_at is null do update set
    hits = case when r.category_id = excluded.category_id then r.hits + 1 else 1 end,
    category_id = excluded.category_id,
    last_used_at = excluded.last_used_at,
    updated_at = excluded.updated_at;
end;
$$;

revoke execute on function public.learn_category_rules(text[], uuid, timestamptz) from public, anon;
grant execute on function public.learn_category_rules(text[], uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- upsert_transaction: expense and income now need a note (decision 2026-10-31).
-- Same signature and body as before plus the note check.
-- ---------------------------------------------------------------------------

create or replace function public.upsert_transaction(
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
  p_source text default 'manual'
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_existing public.transactions;
  v_amount bigint;
  v_rate numeric;
  v_base bigint;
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

  v_amount := case when p_kind = 'expense' then -p_amount::bigint else p_amount::bigint end;

  if v_account.asset = 'BDT' then
    v_rate := null;
    v_base := v_amount;
  else
    if p_rate_to_base is not null then
      if p_rate_to_base !~ '^\d{1,18}(\.\d{1,12})?$' then
        raise exception 'Invalid exchange rate' using errcode = '22023';
      end if;
      v_rate := p_rate_to_base::numeric;
      if v_rate = 0 then
        raise exception 'Invalid exchange rate' using errcode = '22023';
      end if;
    else
      v_rate := public.base_rate(v_account.asset);
      if v_rate is null then
        raise exception 'Exchange rate not available yet' using errcode = '55000';
      end if;
    end if;
    v_base := public.to_base_at(v_amount, v_account.asset, v_rate);
  end if;

  select * into v_existing from public.transactions where id = p_id for update;

  if found then
    if v_existing.kind not in ('expense', 'income') then
      raise exception 'This entry can''t be edited here' using errcode = '22023';
    end if;
    if v_existing.updated_at >= p_updated_at then
      return false;
    end if;
    update public.transactions set
      kind = p_kind,
      account_id = v_account.id,
      asset = v_account.asset,
      amount = v_amount,
      base_amount = v_base,
      rate_to_base = v_rate,
      category_id = p_category_id,
      occurred_at = p_occurred_at,
      note = nullif(trim(p_note), ''),
      updated_at = p_updated_at
    where id = p_id;
  else
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_account.asset, p_kind, v_amount, v_base, v_rate, p_category_id,
      p_occurred_at, nullif(trim(p_note), ''), coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;

  perform public.set_transaction_tags(p_id, p_tags, p_updated_at);
  return true;
end;
$$;
