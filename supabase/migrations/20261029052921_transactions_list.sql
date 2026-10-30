-- Activity list (F9): one RPC for filtered, keyset-paginated transactions with their tags.
-- Follows docs/system-design.md 4.4 ("Activity lists page by the keyset (occurred_at desc, id desc)").

-- Live rows of the caller in [p_start, p_end), newest first, after the (p_cursor_at, p_cursor_id)
-- keyset. Null filters are ignored. Amount bounds are BDT poisha (as text) compared with
-- |base_amount|.
-- Money is returned as text so bigint never passes through a JS number.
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
  category_id uuid,
  occurred_at timestamptz,
  note text,
  source text,
  updated_at timestamptz,
  tags jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    t.id, t.kind, t.account_id, t.asset, t.amount::text, t.base_amount::text,
    t.rate_to_base::text, t.category_id, t.occurred_at, t.note, t.source, t.updated_at,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by lower(g.name))
      from public.transaction_tags tt
      join public.tags g on g.id = tt.tag_id
      where tt.transaction_id = t.id and tt.deleted_at is null and g.deleted_at is null
    ), '[]'::jsonb)
  from public.transactions t
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.occurred_at >= p_start
    and t.occurred_at < p_end
    and (p_kinds is null or t.kind = any (p_kinds))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_account_ids is null or t.account_id = any (p_account_ids))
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
