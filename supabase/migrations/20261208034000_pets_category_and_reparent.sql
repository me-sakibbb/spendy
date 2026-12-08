-- Pets default expense category + subcategory reparenting (F13, F14; docs/system-design.md 4.2, 4.3).
-- 1. Seeds Pets (below Shopping) with Pet food, Vet & health, Grooming & supplies for new & existing users.
-- 2. Updates guard_category_update() to allow moving subcategories between parents of the same kind.
-- 3. Adds move_category_parent(p_id, p_parent_id) RPC.

with inserted_parent as (
  insert into public.default_categories (kind, name, icon, color, sort_order, system_key)
  select 'expense', 'Pets', 'paw-print', '#F59E0B', 75, null
  where not exists (
    select 1 from public.default_categories
    where kind = 'expense' and parent_id is null and lower(name) = 'pets'
  )
  returning id
),
pets_parent as (
  select id from inserted_parent
  union all
  select id from public.default_categories
  where kind = 'expense' and parent_id is null and lower(name) = 'pets'
  limit 1
)
insert into public.default_categories (parent_id, kind, name, icon, color, sort_order)
select p.id, 'expense', c.name, c.icon, '#F59E0B', c.sort_order
from pets_parent p
cross join (values
  ('Pet food', 'utensils', 10),
  ('Vet & health', 'heart-pulse', 20),
  ('Grooming & supplies', 'sparkles', 30)
) as c (name, icon, sort_order)
where not exists (
  select 1 from public.default_categories d
  where d.parent_id = p.id and lower(d.name) = lower(c.name)
);

do $$
declare
  v_uid uuid;
begin
  for v_uid in select id from public.profiles loop
    perform public.seed_user_categories(v_uid);
  end loop;
end $$;

update public.categories p
set sort_order = s.sort_order + 5
from public.categories s
where p.user_id = s.user_id
  and p.kind = 'expense' and p.parent_id is null and lower(p.name) = 'pets' and p.deleted_at is null
  and s.kind = 'expense' and s.parent_id is null and lower(s.name) = 'shopping' and s.deleted_at is null
  and p.sort_order = 75;

create or replace function public.guard_category_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.kind is distinct from old.kind
    or new.system_key is distinct from old.system_key then
    raise exception 'Category type cannot change' using errcode = '22023';
  end if;
  if new.parent_id is distinct from old.parent_id then
    if old.system_key is not null then
      raise exception 'This category cannot change parent' using errcode = '22023';
    end if;
    if new.parent_id is not null and exists (
      select 1 from public.categories
      where parent_id = old.id and deleted_at is null
    ) then
      raise exception 'Categories with subcategories cannot become subcategories' using errcode = '22023';
    end if;
  end if;
  if old.system_key is not null and new.archived_at is not null then
    raise exception 'This category can''t be archived' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.move_category_parent(
  p_id uuid,
  p_parent_id uuid default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cat public.categories;
  v_parent public.categories;
  v_color text;
  v_sort integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_cat
  from public.categories
  where id = p_id and user_id = v_uid and deleted_at is null;

  if not found then
    raise exception 'Unknown category' using errcode = '22023';
  end if;

  if v_cat.system_key is not null then
    raise exception 'This category cannot be moved' using errcode = '22023';
  end if;

  if v_cat.parent_id is not distinct from p_parent_id then
    return;
  end if;

  if p_parent_id is not null then
    if exists (
      select 1 from public.categories
      where parent_id = p_id and deleted_at is null
    ) then
      raise exception 'Categories with subcategories cannot become subcategories' using errcode = '22023';
    end if;

    select * into v_parent
    from public.categories
    where id = p_parent_id
      and user_id = v_uid
      and deleted_at is null
      and parent_id is null
      and kind = v_cat.kind
      and archived_at is null;

    if not found then
      raise exception 'Invalid parent category' using errcode = '22023';
    end if;

    v_color := v_parent.color;
  end if;

  select coalesce(max(sort_order), 0) + 10 into v_sort
  from public.categories
  where user_id = v_uid
    and kind = v_cat.kind
    and parent_id is not distinct from p_parent_id
    and deleted_at is null;

  update public.categories
  set parent_id = p_parent_id,
      color = coalesce(v_color, color),
      sort_order = v_sort,
      updated_at = now()
  where id = p_id and user_id = v_uid;
end;
$$;

revoke execute on function public.move_category_parent(uuid, uuid) from public, anon;
grant execute on function public.move_category_parent(uuid, uuid) to authenticated;
