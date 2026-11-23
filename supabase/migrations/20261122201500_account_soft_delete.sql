-- Account soft-delete support (F5). Follows docs/system-design.md 4.3 and 4.4.
-- Allows soft-deleting an account while keeping its past transactions intact (shown as
-- "Deleted account" in Activity and reports). Existing rows on a soft-deleted account can still
-- be soft-deleted, restored or updated as long as `account_id` does not change to a deleted account.

create or replace function public.check_transaction_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts;
  v_asset_kind text;
begin
  select * into v_account from public.accounts
  where id = new.account_id and user_id = new.user_id;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  if (tg_op = 'INSERT' or new.account_id is distinct from old.account_id)
    and v_account.deleted_at is not null then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  if new.asset <> v_account.asset then
    select kind into v_asset_kind from public.assets where code = new.asset;
    if v_account.type <> 'crypto_exchange' or v_asset_kind <> 'crypto' then
      raise exception 'Amount must be in the account''s currency' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' and v_account.archived_at is not null then
    raise exception 'Account is archived' using errcode = '22023';
  end if;
  return new;
end;
$$;
