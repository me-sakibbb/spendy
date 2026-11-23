-- Home selected account balances (`accounts.show_on_home`) and low cash alert threshold
-- (`profiles.low_cash_threshold_base`, default 50000 poisha = ৳500, 0 disables alert).
-- Follows docs/system-design.md sections 4.1 and 4.3.

alter table public.accounts
  add column if not exists show_on_home boolean not null default false;

-- Existing Cash, Mobile wallet, and Bank accounts default to visible on Home.
update public.accounts
set show_on_home = (type in ('cash', 'mobile_wallet', 'bank'));

-- New accounts created via create_account default show_on_home = true for cash/mobile_wallet/bank.
create or replace function public.create_account(
  p_template_id uuid,
  p_name text,
  p_icon text,
  p_color text,
  p_opening_balance text,
  p_type text default null,
  p_asset text default null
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

  if coalesce(trim(p_icon), '') = '' then
    raise exception 'Invalid icon' using errcode = '22023';
  end if;

  insert into public.accounts (
    user_id, template_id, name, type, asset, icon, color, opening_balance, sort_order, show_on_home
  )
  values (
    v_uid, p_template_id, trim(p_name), v_type, v_asset, p_icon, p_color,
    p_opening_balance::bigint,
    (select coalesce(max(sort_order), 0) + 10 from public.accounts
     where user_id = v_uid and deleted_at is null),
    v_type in ('cash', 'mobile_wallet', 'bank')
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Low cash alert threshold in BDT poisha (default 50000 = ৳500; 0 disables the alert).
alter table public.profiles
  add column if not exists low_cash_threshold_base bigint not null default 50000
    check (low_cash_threshold_base >= 0);
