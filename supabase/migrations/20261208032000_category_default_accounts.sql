-- Category -> default account mapping (F8, F13, F14; docs/system-design.md sections 4.3 and 4.4).
-- Adds categories.default_account_id and RPCs set_category_default_account / category_recent_accounts.

alter table public.categories
  add column if not exists default_account_id uuid references public.accounts(id) on delete set null;

create or replace function public.set_category_default_account(
  p_category_id uuid,
  p_account_id uuid default null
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

  if p_account_id is not null then
    perform 1
    from public.accounts
    where id = p_account_id and user_id = v_uid and deleted_at is null;
    if not found then
      raise exception 'Unknown account' using errcode = '22023';
    end if;
  end if;

  update public.categories
  set default_account_id = p_account_id,
      updated_at = now()
  where id = p_category_id
    and user_id = v_uid
    and deleted_at is null;
end;
$$;

revoke execute on function public.set_category_default_account(uuid, uuid) from public, anon;
grant execute on function public.set_category_default_account(uuid, uuid) to authenticated;

create or replace function public.category_recent_accounts()
returns table (category_id uuid, account_id uuid, used_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (t.category_id)
    t.category_id,
    t.account_id,
    t.occurred_at as used_at
  from public.transactions t
  join public.accounts a on a.id = t.account_id
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.kind in ('expense', 'income')
    and t.category_id is not null
    and a.deleted_at is null
    and a.archived_at is null
    and a.is_liquid = true
  order by t.category_id, t.occurred_at desc, t.created_at desc;
$$;

revoke execute on function public.category_recent_accounts() from public, anon;
grant execute on function public.category_recent_accounts() to authenticated;
