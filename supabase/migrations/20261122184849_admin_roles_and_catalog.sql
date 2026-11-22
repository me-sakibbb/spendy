-- Admin Panel & RBAC completion (F3 user_roles + JWT hook, F31 catalog integrity/reordering, F32 user stats).
-- Follows docs/system-design.md sections 4.1, 4.2 and 7.

-- ---------------------------------------------------------------------------
-- user_roles (4.1) & custom_access_token_hook (F3, F32)
-- Read only by supabase_auth_admin (hook) and service_role (admin API routes).
-- Never readable or writable directly by clients.
-- ---------------------------------------------------------------------------

create table public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin')),
  created_at timestamptz not null default now()
);

alter table public.user_roles enable row level security;

revoke all on table public.user_roles from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant select on table public.user_roles to supabase_auth_admin;

create policy "user_roles: auth hook select" on public.user_roles
  for select to supabase_auth_admin
  using (true);

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims jsonb;
  v_role text;
begin
  select role into v_role
  from public.user_roles
  where user_id = (event ->> 'user_id')::uuid;

  v_claims := coalesce(event -> 'claims', '{}'::jsonb);
  if v_role is not null then
    v_claims := jsonb_set(v_claims, '{app_role}', to_jsonb(v_role));
  else
    v_claims := v_claims - 'app_role';
  end if;

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- default_categories integrity guards (4.2, F31)
-- Subcategories are 1 level deep, share their parent's kind & color, and system rows
-- (fees, other, income_other) cannot be deleted.
-- ---------------------------------------------------------------------------

create function public.check_default_category()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent public.default_categories;
  v_has_children boolean;
begin
  if tg_op = 'UPDATE' then
    select exists (
      select 1 from public.default_categories where parent_id = new.id
    ) into v_has_children;

    if v_has_children and (new.parent_id is not null or new.kind is distinct from old.kind) then
      raise exception 'Categories with subcategories cannot change type or become a subcategory'
        using errcode = '22023';
    end if;
  end if;

  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'A category cannot be its own parent' using errcode = '22023';
    end if;
    select * into v_parent from public.default_categories where id = new.parent_id;
    if not found or v_parent.parent_id is not null or v_parent.kind <> new.kind then
      raise exception 'Invalid parent category' using errcode = '22023';
    end if;
    new.color := v_parent.color;
  end if;

  return new;
end;
$$;

revoke execute on function public.check_default_category() from public, anon, authenticated;

create trigger default_categories_check
  before insert or update on public.default_categories
  for each row execute function public.check_default_category();

create function public.sync_default_category_children_color()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.default_categories
  set color = new.color
  where parent_id = new.id and color is distinct from new.color;
  return null;
end;
$$;

revoke execute on function public.sync_default_category_children_color() from public, anon, authenticated;

create trigger default_categories_sync_color
  after update of color on public.default_categories
  for each row
  when (old.parent_id is null and new.color is distinct from old.color)
  execute function public.sync_default_category_children_color();

create function public.guard_default_category_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.system_key is not null then
    raise exception 'System default categories cannot be deleted' using errcode = '22023';
  end if;
  return old;
end;
$$;

revoke execute on function public.guard_default_category_delete() from public, anon, authenticated;

create trigger default_categories_guard_delete
  before delete on public.default_categories
  for each row execute function public.guard_default_category_delete();

-- ---------------------------------------------------------------------------
-- Admin catalog reorder RPCs (F31). Run as caller (RLS + explicit is_admin check).
-- ---------------------------------------------------------------------------

create function public.reorder_asset_templates(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  update public.asset_templates t
  set sort_order = x.position * 10
  from unnest(p_ids) with ordinality as x (id, position)
  where t.id = x.id;
end;
$$;

revoke execute on function public.reorder_asset_templates(uuid[]) from public, anon;
grant execute on function public.reorder_asset_templates(uuid[]) to authenticated;

create function public.reorder_fee_presets(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  update public.fee_presets p
  set sort_order = x.position * 10, updated_at = now()
  from unnest(p_ids) with ordinality as x (id, position)
  where p.id = x.id;
end;
$$;

revoke execute on function public.reorder_fee_presets(uuid[]) from public, anon;
grant execute on function public.reorder_fee_presets(uuid[]) to authenticated;

create function public.reorder_default_categories(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  update public.default_categories c
  set sort_order = x.position * 10
  from unnest(p_ids) with ordinality as x (id, position)
  where c.id = x.id;
end;
$$;

revoke execute on function public.reorder_default_categories(uuid[]) from public, anon;
grant execute on function public.reorder_default_categories(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin user stats RPC (F32, service_role only): live row counts per user in one query.
-- ---------------------------------------------------------------------------

create function public.admin_user_stats(p_user_ids uuid[])
returns table (
  user_id uuid,
  accounts_count bigint,
  transactions_count bigint,
  budgets_count bigint,
  loans_count bigint,
  contacts_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id as user_id,
    coalesce(a.cnt, 0) as accounts_count,
    coalesce(t.cnt, 0) as transactions_count,
    coalesce(b.cnt, 0) as budgets_count,
    coalesce(l.cnt, 0) as loans_count,
    coalesce(c.cnt, 0) as contacts_count
  from unnest(coalesce(p_user_ids, '{}')) as u (id)
  left join (
    select user_id, count(*) as cnt
    from public.accounts
    where deleted_at is null and user_id = any (p_user_ids)
    group by user_id
  ) a on a.user_id = u.id
  left join (
    select user_id, count(*) as cnt
    from public.transactions
    where deleted_at is null and user_id = any (p_user_ids)
    group by user_id
  ) t on t.user_id = u.id
  left join (
    select user_id, count(*) as cnt
    from public.budgets
    where deleted_at is null and user_id = any (p_user_ids)
    group by user_id
  ) b on b.user_id = u.id
  left join (
    select user_id, count(*) as cnt
    from public.loans
    where deleted_at is null and user_id = any (p_user_ids)
    group by user_id
  ) l on l.user_id = u.id
  left join (
    select user_id, count(*) as cnt
    from public.contacts
    where deleted_at is null and user_id = any (p_user_ids)
    group by user_id
  ) c on c.user_id = u.id;
$$;

revoke execute on function public.admin_user_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_user_stats(uuid[]) to service_role;
