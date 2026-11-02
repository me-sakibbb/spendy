-- Category management (F14): create, edit, archive and reorder the user's own categories.
-- Follows docs/system-design.md 4.3:
--   - kind and parent are fixed after creation (budgets and reports stay consistent);
--   - system categories (fees, other, income_other) can be edited but never archived;
--   - subcategories take their parent's color;
--   - archiving a parent archives its live subcategories with the same timestamp, so
--     restoring the parent brings back exactly those.

-- ---------------------------------------------------------------------------
-- Guard: direct updates (allowed by RLS) can't break the rules either.
-- ---------------------------------------------------------------------------

create function public.guard_category_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.kind is distinct from old.kind
    or new.parent_id is distinct from old.parent_id
    or new.system_key is distinct from old.system_key then
    raise exception 'Category type and parent cannot change' using errcode = '22023';
  end if;
  if old.system_key is not null and new.archived_at is not null then
    raise exception 'This category can''t be archived' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_category_update() from public, anon, authenticated;

create trigger categories_guard_update
  before update on public.categories
  for each row execute function public.guard_category_update();

-- ---------------------------------------------------------------------------
-- create_category: the id comes from the client (offline-first, T6). New categories go last
-- among their siblings. A subcategory takes its parent's color; p_color is ignored for it.
-- ---------------------------------------------------------------------------

create function public.create_category(
  p_id uuid,
  p_kind text,
  p_parent_id uuid,
  p_name text,
  p_icon text,
  p_color text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_parent public.categories;
  v_color text := p_color;
  v_sort integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_parent_id is not null then
    select * into v_parent from public.categories
    where id = p_parent_id and user_id = v_uid and deleted_at is null;
    if not found or v_parent.parent_id is not null or v_parent.kind <> p_kind then
      raise exception 'Invalid parent category' using errcode = '22023';
    end if;
    if v_parent.archived_at is not null then
      raise exception 'Parent category is archived' using errcode = '22023';
    end if;
    v_color := v_parent.color;
  end if;

  select coalesce(max(sort_order), 0) + 10 into v_sort
  from public.categories
  where user_id = v_uid
    and kind = p_kind
    and parent_id is not distinct from p_parent_id
    and deleted_at is null;

  insert into public.categories (id, user_id, parent_id, kind, name, icon, color, sort_order)
  values (p_id, v_uid, p_parent_id, p_kind, btrim(p_name), p_icon, v_color, v_sort);

  return p_id;
end;
$$;

revoke execute on function public.create_category(uuid, text, uuid, text, text, text)
  from public, anon;
grant execute on function public.create_category(uuid, text, uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- update_category: name, icon and (top level only) color. A parent's new color is copied to
-- its subcategories.
-- ---------------------------------------------------------------------------

create function public.update_category(
  p_id uuid,
  p_name text,
  p_icon text,
  p_color text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_category public.categories;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  update public.categories c
  set name = btrim(p_name),
      icon = p_icon,
      color = case when c.parent_id is null then p_color else c.color end,
      updated_at = now()
  where c.id = p_id and c.user_id = v_uid and c.deleted_at is null
  returning * into v_category;

  if not found then
    raise exception 'Unknown category' using errcode = '22023';
  end if;

  if v_category.parent_id is null then
    update public.categories
    set color = v_category.color, updated_at = now()
    where parent_id = p_id and user_id = v_uid and color <> v_category.color;
  end if;
end;
$$;

revoke execute on function public.update_category(uuid, text, text, text) from public, anon;
grant execute on function public.update_category(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- set_category_archived: archive or restore. History keeps the category; only new entries
-- can't pick it (check_transaction_category). A subcategory can't be restored while its
-- parent is archived.
-- ---------------------------------------------------------------------------

create function public.set_category_archived(p_id uuid, p_archived boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_category public.categories;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_category from public.categories
  where id = p_id and user_id = v_uid and deleted_at is null
  for update;
  if not found then
    raise exception 'Unknown category' using errcode = '22023';
  end if;

  if p_archived then
    if v_category.archived_at is not null then
      return;
    end if;
    -- guard_category_update rejects system categories.
    update public.categories set archived_at = v_now, updated_at = v_now where id = p_id;
    if v_category.parent_id is null then
      update public.categories set archived_at = v_now, updated_at = v_now
      where parent_id = p_id and user_id = v_uid and archived_at is null and deleted_at is null;
    end if;
  else
    if v_category.archived_at is null then
      return;
    end if;
    if v_category.parent_id is not null and exists (
      select 1 from public.categories
      where id = v_category.parent_id and archived_at is not null
    ) then
      raise exception 'Restore its parent category first' using errcode = '22023';
    end if;
    update public.categories set archived_at = null, updated_at = v_now where id = p_id;
    if v_category.parent_id is null then
      update public.categories set archived_at = null, updated_at = v_now
      where parent_id = p_id and user_id = v_uid and archived_at = v_category.archived_at;
    end if;
  end if;
end;
$$;

revoke execute on function public.set_category_archived(uuid, boolean) from public, anon;
grant execute on function public.set_category_archived(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- reorder_categories: the client sends one sibling list (top level of a kind, or one parent's
-- subcategories) in its new order.
-- ---------------------------------------------------------------------------

create function public.reorder_categories(p_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.categories c
  set sort_order = x.position * 10, updated_at = now()
  from unnest(p_ids) with ordinality as x (id, position)
  where c.id = x.id and c.user_id = (select auth.uid());
$$;

revoke execute on function public.reorder_categories(uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid[]) to authenticated;
