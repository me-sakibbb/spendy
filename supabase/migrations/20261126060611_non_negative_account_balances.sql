-- Non-negative account balance invariant (system-design 4.4).
-- Enforced via a DEFERRABLE INITIALLY DEFERRED constraint trigger on account_balances
-- so multi-leg RPCs (transfers, edits, fees, variance settlements) check only the final
-- committed balance rather than intermediate deltas.

create or replace function public.check_account_balance_non_negative()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
begin
  select balance into v_balance
  from public.account_balances
  where account_id = new.account_id and asset = new.asset;

  if v_balance is not null and v_balance < 0 then
    -- Allow inflows that move a pre-existing negative balance closer to zero; block
    -- any write that makes a balance negative or pushes it further negative.
    if tg_op = 'INSERT' or v_balance < old.balance then
      raise exception 'Insufficient balance' using errcode = '22023';
    end if;
  end if;

  return null;
end;
$$;

revoke execute on function public.check_account_balance_non_negative()
  from public, anon, authenticated;

drop trigger if exists account_balances_non_negative on public.account_balances;
create constraint trigger account_balances_non_negative
  after insert or update on public.account_balances
  deferrable initially deferred
  for each row execute function public.check_account_balance_non_negative();
