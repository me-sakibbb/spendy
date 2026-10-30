-- Transactions (F8, F9) with default categories (F13) and tags.
-- Follows docs/system-design.md sections 4.2-4.4 and 7. Adds the category tables, tags,
-- the ledger's category/merchant columns, and the RPCs clients use to write expense/income rows.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- default_categories (4.2): the F13 set, admin-managed (F31), copied to each user at sign-up
-- ---------------------------------------------------------------------------

create table public.default_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.default_categories (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income')),
  name text not null check (char_length(name) between 1 and 60),
  icon text not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  system_key text unique check (system_key in ('fees', 'other', 'income_other'))
);

alter table public.default_categories enable row level security;

create policy "default_categories: select" on public.default_categories
  for select to authenticated using (true);
create policy "default_categories: admin insert" on public.default_categories
  for insert to authenticated with check ((select public.is_admin()));
create policy "default_categories: admin update" on public.default_categories
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "default_categories: admin delete" on public.default_categories
  for delete to authenticated using ((select public.is_admin()));

-- Icons are lucide names; subcategories take their parent's color.
with parents as (
  insert into public.default_categories (kind, name, icon, color, sort_order, system_key) values
    ('expense', 'Food & Dining', 'utensils', '#F97316', 10, null),
    ('expense', 'Transport', 'car', '#3B82F6', 20, null),
    ('expense', 'Bills & Utilities', 'receipt', '#EAB308', 30, null),
    ('expense', 'Housing', 'house', '#8B5CF6', 40, null),
    ('expense', 'Health', 'heart-pulse', '#EF4444', 50, null),
    ('expense', 'Education', 'graduation-cap', '#0EA5E9', 60, null),
    ('expense', 'Shopping', 'shopping-bag', '#EC4899', 70, null),
    ('expense', 'Entertainment', 'clapperboard', '#A855F7', 80, null),
    ('expense', 'Personal Care', 'sparkles', '#14B8A6', 90, null),
    ('expense', 'Subscriptions', 'repeat', '#6366F1', 100, null),
    ('expense', 'Family & Gifts', 'gift', '#F43F5E', 110, null),
    ('expense', 'Donations/Zakat', 'hand-heart', '#10B981', 120, null),
    ('expense', 'Travel', 'plane', '#06B6D4', 130, null),
    ('expense', 'Fees & Charges', 'receipt-text', '#64748B', 140, 'fees'),
    ('expense', 'Other', 'circle-ellipsis', '#94A3B8', 150, 'other'),
    ('income', 'Salary', 'briefcase', '#3DDC97', 10, null),
    ('income', 'Business/Freelance', 'store', '#22C55E', 20, null),
    ('income', 'Gifts received', 'gift', '#F43F5E', 30, null),
    ('income', 'Investment returns', 'trending-up', '#F0B90B', 40, null),
    ('income', 'Refunds', 'rotate-ccw', '#0EA5E9', 50, null),
    ('income', 'Other', 'circle-ellipsis', '#94A3B8', 60, 'income_other')
  returning id, kind, name, color
)
insert into public.default_categories (parent_id, kind, name, icon, color, sort_order)
select p.id, p.kind, c.name, c.icon, p.color, c.sort_order
from (values
  ('Food & Dining', 'Groceries', 'shopping-basket', 10),
  ('Food & Dining', 'Restaurants', 'utensils-crossed', 20),
  ('Food & Dining', 'Street food/Snacks', 'sandwich', 30),
  ('Food & Dining', 'Delivery', 'bike', 40),
  ('Transport', 'Rickshaw/CNG', 'car-taxi-front', 10),
  ('Transport', 'Ride-sharing', 'car-front', 20),
  ('Transport', 'Fuel', 'fuel', 30),
  ('Transport', 'Bus/Metro', 'bus', 40),
  ('Bills & Utilities', 'Electricity', 'zap', 10),
  ('Bills & Utilities', 'Gas', 'flame', 20),
  ('Bills & Utilities', 'Water', 'droplet', 30),
  ('Bills & Utilities', 'Internet', 'wifi', 40),
  ('Bills & Utilities', 'Mobile recharge', 'smartphone', 50),
  ('Housing', 'Rent', 'key-round', 10),
  ('Housing', 'Maintenance', 'wrench', 20),
  ('Shopping', 'Clothes', 'shirt', 10),
  ('Shopping', 'Electronics', 'laptop', 20),
  ('Shopping', 'Household', 'sofa', 30)
) as c (parent, name, icon, sort_order)
join parents p on p.kind = 'expense' and p.name = c.parent;

-- ---------------------------------------------------------------------------
-- categories (4.3): each user's own copy
-- ---------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid references public.categories (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income')),
  name text not null check (char_length(name) between 1 and 60),
  icon text not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  archived_at timestamptz,
  system_key text check (system_key in ('fees', 'other', 'income_other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index categories_user_sort on public.categories (user_id, kind, sort_order)
  where deleted_at is null;
create index categories_user_seq on public.categories (user_id, server_seq);
create unique index categories_user_system_key on public.categories (user_id, system_key)
  where system_key is not null and deleted_at is null;

create trigger categories_server_seq
  before insert or update on public.categories
  for each row execute function public.set_server_seq();

alter table public.categories enable row level security;

create policy "categories: select own" on public.categories
  for select to authenticated using (user_id = (select auth.uid()));
create policy "categories: insert own" on public.categories
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "categories: update own" on public.categories
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "categories: delete own" on public.categories
  for delete to authenticated using (user_id = (select auth.uid()));

-- Subcategories are one level deep, belong to the same user and share their parent's kind.
create function public.check_category_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent public.categories;
begin
  if new.parent_id is null then
    return new;
  end if;
  select * into v_parent from public.categories
  where id = new.parent_id and user_id = new.user_id and deleted_at is null;
  if not found or v_parent.parent_id is not null or v_parent.kind <> new.kind then
    raise exception 'Invalid parent category' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_category_parent() from public, anon, authenticated;

create trigger categories_check_parent
  before insert or update on public.categories
  for each row execute function public.check_category_parent();

-- Copies default_categories to one user. Ids are derived from (user, default id), so running
-- it twice is a no-op. Parents go first so the parent check finds them.
create function public.seed_user_categories(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.categories (
    id, user_id, parent_id, kind, name, icon, color, sort_order, system_key
  )
  select
    md5(p_user_id::text || d.id::text)::uuid, p_user_id, null,
    d.kind, d.name, d.icon, d.color, d.sort_order, d.system_key
  from public.default_categories d
  where d.parent_id is null
  on conflict (id) do nothing;

  insert into public.categories (
    id, user_id, parent_id, kind, name, icon, color, sort_order, system_key
  )
  select
    md5(p_user_id::text || d.id::text)::uuid, p_user_id, md5(p_user_id::text || d.parent_id::text)::uuid,
    d.kind, d.name, d.icon, d.color, d.sort_order, d.system_key
  from public.default_categories d
  where d.parent_id is not null
  on conflict (id) do nothing;
end;
$$;

revoke execute on function public.seed_user_categories(uuid) from public, anon, authenticated;

-- Sign-up now also copies the default categories (system-design 4.1).
create or replace function public.handle_new_user()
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
  perform public.seed_user_categories(new.id);
  return new;
end;
$$;

-- Users who signed up before F13.
select public.seed_user_categories(id) from auth.users;

-- ---------------------------------------------------------------------------
-- tags (4.4): created on first use; unique per user ignoring case
-- ---------------------------------------------------------------------------

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create unique index tags_user_name on public.tags (user_id, lower(name)) where deleted_at is null;
create index tags_user_seq on public.tags (user_id, server_seq);

create trigger tags_server_seq
  before insert or update on public.tags
  for each row execute function public.set_server_seq();

alter table public.tags enable row level security;

create policy "tags: select own" on public.tags
  for select to authenticated using (user_id = (select auth.uid()));
create policy "tags: insert own" on public.tags
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "tags: update own" on public.tags
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "tags: delete own" on public.tags
  for delete to authenticated using (user_id = (select auth.uid()));

create table public.transaction_tags (
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null,
  primary key (transaction_id, tag_id)
);

create index transaction_tags_tag on public.transaction_tags (tag_id) where deleted_at is null;
create index transaction_tags_user_seq on public.transaction_tags (user_id, server_seq);

create trigger transaction_tags_server_seq
  before insert or update on public.transaction_tags
  for each row execute function public.set_server_seq();

alter table public.transaction_tags enable row level security;

-- Both sides must be the caller's own rows.
create policy "transaction_tags: select own" on public.transaction_tags
  for select to authenticated using (user_id = (select auth.uid()));
create policy "transaction_tags: insert own" on public.transaction_tags
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.transactions t
                where t.id = transaction_id and t.user_id = (select auth.uid()))
    and exists (select 1 from public.tags g
                where g.id = tag_id and g.user_id = (select auth.uid()))
  );
create policy "transaction_tags: update own" on public.transaction_tags
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "transaction_tags: delete own" on public.transaction_tags
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- transactions: category and merchant (F8, F13, F15)
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column category_id uuid references public.categories (id),
  add column merchant text check (char_length(merchant) <= 120);

-- Keyset pagination for Activity: (occurred_at desc, id desc).
drop index public.transactions_user_occurred;
create index transactions_user_occurred on public.transactions (user_id, occurred_at desc, id desc)
  where deleted_at is null;
create index transactions_user_category on public.transactions (user_id, category_id, occurred_at)
  where deleted_at is null;
create index transactions_note_trgm on public.transactions
  using gin (note extensions.gin_trgm_ops) where deleted_at is null;

-- Expense/income/fee rows need an own, matching-kind category (fees use an expense category);
-- other kinds have none. Expense and income can't be dated in the future (5 min clock skew).
create function public.check_transaction_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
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

  if new.kind in ('expense', 'income')
    and (tg_op = 'INSERT' or new.occurred_at is distinct from old.occurred_at)
    and new.occurred_at > now() + interval '5 minutes' then
    raise exception 'Date can''t be in the future' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_transaction_category() from public, anon, authenticated;

create trigger transactions_check_category
  before insert or update on public.transactions
  for each row execute function public.check_transaction_category();

-- ---------------------------------------------------------------------------
-- Ledger write RPCs (system-design 4.4 "Ledger writes"). Run as the caller, so RLS applies.
-- Money and rates are passed as text so they never pass through a JS number.
-- ---------------------------------------------------------------------------

-- Minor units of `p_asset` -> BDT poisha at `p_rate` (BDT per major unit), half away from zero.
create function public.to_base_at(p_amount bigint, p_asset text, p_rate numeric)
returns bigint
language sql
stable
set search_path = ''
as $$
  select round(p_amount * p_rate * power(10::numeric, 2 - a.scale))::bigint
  from public.assets a
  where a.code = p_asset;
$$;

revoke execute on function public.to_base_at(bigint, text, numeric) from public, anon;
grant execute on function public.to_base_at(bigint, text, numeric) to authenticated;

-- Points one transaction's live tags at exactly `p_tags` (names, created on first use).
create function public.set_transaction_tags(
  p_transaction_id uuid,
  p_tags text[],
  p_updated_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_names text[];
  v_tag_ids uuid[];
begin
  -- Trimmed, inner spaces collapsed, deduplicated ignoring case (first spelling wins).
  select coalesce(array_agg(name order by first_pos), '{}') into v_names
  from (
    select distinct on (lower(n)) n as name, pos as first_pos
    from (
      select regexp_replace(trim(t), '\s+', ' ', 'g') as n, pos
      from unnest(coalesce(p_tags, '{}')) with ordinality as x (t, pos)
    ) cleaned
    where n <> ''
    order by lower(n), pos
  ) unique_names;

  if cardinality(v_names) > 10 then
    raise exception 'Use at most 10 tags' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_names) n where char_length(n) > 30) then
    raise exception 'Tags can be at most 30 characters' using errcode = '22023';
  end if;

  insert into public.tags (user_id, name, created_at, updated_at)
  select v_uid, n, p_updated_at, p_updated_at from unnest(v_names) n
  on conflict (user_id, lower(name)) where deleted_at is null do nothing;

  select coalesce(array_agg(id), '{}') into v_tag_ids
  from public.tags
  where user_id = v_uid and deleted_at is null and lower(name) in (select lower(n) from unnest(v_names) n);

  update public.transaction_tags
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where transaction_id = p_transaction_id and deleted_at is null and tag_id <> all (v_tag_ids);

  insert into public.transaction_tags (transaction_id, tag_id, user_id, created_at, updated_at)
  select p_transaction_id, t, v_uid, p_updated_at, p_updated_at from unnest(v_tag_ids) t
  on conflict (transaction_id, tag_id) do update
    set deleted_at = null, updated_at = excluded.updated_at
    where public.transaction_tags.deleted_at is not null;
end;
$$;

-- Callable by authenticated because upsert_transaction (invoker) calls it; RLS still applies.
revoke execute on function public.set_transaction_tags(uuid, text[], timestamptz) from public, anon;
grant execute on function public.set_transaction_tags(uuid, text[], timestamptz) to authenticated;

-- Inserts or updates one expense/income row and its tags. Last write wins on `updated_at`:
-- returns false (and changes nothing) when the stored row is as new or newer.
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

revoke execute on function public.upsert_transaction(uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text)
  from public, anon;
grant execute on function public.upsert_transaction(uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text)
  to authenticated;

-- Soft delete (F9). Returns false when the row is already deleted or has a newer edit.
create function public.delete_transaction(p_id uuid, p_updated_at timestamptz)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with changed as (
    update public.transactions
    set deleted_at = p_updated_at, updated_at = p_updated_at
    where id = p_id
      and user_id = (select auth.uid())
      and kind in ('expense', 'income')
      and deleted_at is null
      and updated_at < p_updated_at
    returning 1
  )
  select exists (select 1 from changed);
$$;

revoke execute on function public.delete_transaction(uuid, timestamptz) from public, anon;
grant execute on function public.delete_transaction(uuid, timestamptz) to authenticated;

-- Undo of a delete. Returns false when the row is live or has a newer edit.
create function public.restore_transaction(p_id uuid, p_updated_at timestamptz)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with changed as (
    update public.transactions
    set deleted_at = null, updated_at = p_updated_at
    where id = p_id
      and user_id = (select auth.uid())
      and kind in ('expense', 'income')
      and deleted_at is not null
      and updated_at < p_updated_at
    returning 1
  )
  select exists (select 1 from changed);
$$;

revoke execute on function public.restore_transaction(uuid, timestamptz) from public, anon;
grant execute on function public.restore_transaction(uuid, timestamptz) to authenticated;

-- Quick add smart defaults (F8): the last used active account (`kind = 'account'`), then the
-- most recently used live categories per kind, newest first, at most 8 each (last 90 days).
create function public.quick_add_defaults()
returns table (kind text, id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  (
    select 'account', t.account_id
    from public.transactions t
    join public.accounts a on a.id = t.account_id
    where t.user_id = (select auth.uid())
      and t.deleted_at is null
      and t.kind in ('expense', 'income')
      and a.archived_at is null
      and a.deleted_at is null
    order by t.created_at desc
    limit 1
  )
  union all
  (
    select r.kind, r.category_id
    from (
      select
        t.kind,
        t.category_id,
        row_number() over (partition by t.kind order by max(t.created_at) desc) as position
      from public.transactions t
      join public.categories c on c.id = t.category_id
      where t.user_id = (select auth.uid())
        and t.deleted_at is null
        and t.kind in ('expense', 'income')
        and t.occurred_at > now() - interval '90 days'
        and c.archived_at is null
        and c.deleted_at is null
      group by t.kind, t.category_id
    ) r
    where r.position <= 8
    order by r.kind, r.position
  );
$$;

revoke execute on function public.quick_add_defaults() from public, anon;
grant execute on function public.quick_add_defaults() to authenticated;
