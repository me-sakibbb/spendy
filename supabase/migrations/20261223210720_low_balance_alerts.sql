-- Per-account low-balance alerts (F4, F5, F16; docs/system-design.md sections 4.3 and 11).
-- Adds accounts.low_balance_threshold_base (BDT poisha, 0 disables), backfills Cash/bKash/Rapid Pass,
-- and extends create_account with optional p_low_balance_threshold_base.

alter table public.accounts
  add column if not exists low_balance_threshold_base bigint not null default 0
    check (low_balance_threshold_base >= 0);

-- Backfill existing live accounts:
-- - Cash inherits the user's profiles.low_cash_threshold_base (default ৳500).
-- - bKash mobile wallets default to ৳2,000.
-- - Transit cards (Rapid Pass / MRT Pass) default to ৳200.
update public.accounts a
set low_balance_threshold_base = coalesce(
  (select p.low_cash_threshold_base from public.profiles p where p.id = a.user_id),
  50000
)
where a.deleted_at is null
  and a.type = 'cash';

update public.accounts a
set low_balance_threshold_base = 200000
where a.deleted_at is null
  and a.type = 'mobile_wallet'
  and (
    lower(a.name) like '%bkash%'
    or a.template_id in (select id from public.asset_templates where lower(name) = 'bkash')
  );

update public.accounts a
set low_balance_threshold_base = 20000
where a.deleted_at is null
  and (
    a.type = 'transit_card'
    or lower(a.name) like '%rapid pass%'
    or lower(a.name) like '%mrt pass%'
  );

-- Extend create_account with optional p_low_balance_threshold_base while keeping all prior checks.
drop function if exists public.create_account(uuid, text, text, text, text, text, text, boolean);

create or replace function public.create_account(
  p_template_id uuid,
  p_name text,
  p_icon text,
  p_color text,
  p_opening_balance text,
  p_type text default null,
  p_asset text default null,
  p_is_liquid boolean default null,
  p_low_balance_threshold_base text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_template public.asset_templates;
  v_type text := p_type;
  v_asset text := p_asset;
  v_threshold bigint;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_template_id is not null then
    select * into v_template
    from public.asset_templates where id = p_template_id and active;
    if not found then
      raise exception 'Unknown account template' using errcode = '22023';
    end if;
    v_type := v_template.type;
    if v_template.type in ('virtual_card', 'stock_broker')
      and p_asset in ('BDT', 'USD') then
      v_asset := p_asset;
    else
      v_asset := v_template.default_asset;
    end if;
  elsif v_type is null
    or v_type not in ('cash', 'mobile_wallet', 'bank', 'virtual_card', 'transit_card', 'custom')
    or v_asset is null or v_asset not in ('BDT', 'USD') then
    raise exception 'Invalid custom account' using errcode = '22023';
  end if;

  if p_opening_balance !~ '^\d{1,18}$' then
    raise exception 'Invalid opening balance' using errcode = '22023';
  end if;

  if p_low_balance_threshold_base is not null and trim(p_low_balance_threshold_base) <> '' then
    if trim(p_low_balance_threshold_base) !~ '^\d{1,18}$' then
      raise exception 'Invalid low balance threshold' using errcode = '22023';
    end if;
    v_threshold := trim(p_low_balance_threshold_base)::bigint;
  elsif v_type = 'cash' then
    v_threshold := 50000;
  elsif v_type = 'mobile_wallet' and (
    lower(trim(coalesce(p_name, ''))) like '%bkash%'
    or lower(coalesce(v_template.name, '')) = 'bkash'
  ) then
    v_threshold := 200000;
  elsif v_type = 'transit_card'
    or lower(trim(coalesce(p_name, ''))) like '%rapid pass%'
    or lower(trim(coalesce(p_name, ''))) like '%mrt pass%' then
    v_threshold := 20000;
  else
    v_threshold := 0;
  end if;

  if coalesce(trim(p_icon), '') = '' then
    raise exception 'Invalid icon' using errcode = '22023';
  end if;

  insert into public.accounts (
    user_id, template_id, name, type, asset, icon, color, opening_balance, sort_order,
    show_on_home, is_liquid, low_balance_threshold_base
  )
  values (
    v_uid, p_template_id, trim(p_name), v_type, v_asset, p_icon, p_color,
    p_opening_balance::bigint,
    (select coalesce(max(sort_order), 0) + 10 from public.accounts
     where user_id = v_uid and deleted_at is null),
    v_type in ('cash', 'mobile_wallet', 'bank'),
    coalesce(p_is_liquid, v_type not in ('stock_broker', 'crypto_exchange')),
    v_threshold
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.create_account(uuid, text, text, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.create_account(uuid, text, text, text, text, text, text, boolean, text) to authenticated;
