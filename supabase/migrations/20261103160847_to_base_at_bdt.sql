-- to_base_at returned null for BDT (its rate is null), so upsert_transfer's BDT legs failed the
-- `base_amount not null` constraint. BDT is the base currency: its minor units are already poisha.
create or replace function public.to_base_at(p_amount bigint, p_asset text, p_rate numeric)
returns bigint
language sql
stable
set search_path = ''
as $$
  select case
    when p_asset = 'BDT' then p_amount
    else round(p_amount * p_rate * power(10::numeric, 2 - a.scale))::bigint
  end
  from public.assets a
  where a.code = p_asset;
$$;
