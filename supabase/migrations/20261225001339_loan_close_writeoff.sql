-- Loan close / write-off on near-complete repayments (F29; docs/system-design.md 4.4, 4.6, 7, 11).
-- Adds `loan_writeoff_expense` and `loan_writeoff_income` transaction kinds and corresponding
-- `loan_expense` / `loan_income` system categories. Write-off rows count in spending/income
-- totals without changing account balances.

-- ---------------------------------------------------------------------------
-- 1. Transaction kinds & system categories
-- ---------------------------------------------------------------------------

alter table public.transactions
  drop constraint if exists transactions_kind_check;

alter table public.transactions
  add constraint transactions_kind_check check (kind in (
    'expense', 'income', 'fee', 'transfer_out', 'transfer_in', 'adjustment',
    'loan_out', 'loan_in', 'repay_in', 'repay_out', 'trade_out', 'trade_in',
    'disburse_hold', 'disburse_out', 'interest_income', 'interest_expense',
    'loan_writeoff_expense', 'loan_writeoff_income'
  ));

alter table public.default_categories
  drop constraint if exists default_categories_system_key_check;

alter table public.default_categories
  add constraint default_categories_system_key_check
  check (system_key in ('fees', 'other', 'income_other', 'loan_expense', 'loan_income'));

alter table public.categories
  drop constraint if exists categories_system_key_check;

alter table public.categories
  add constraint categories_system_key_check
  check (system_key in ('fees', 'other', 'income_other', 'loan_expense', 'loan_income'));

insert into public.default_categories (kind, name, icon, color, sort_order, system_key)
select 'expense', 'Loan Expense', 'hand-coins', '#F43F5E', 105, 'loan_expense'
where not exists (
  select 1 from public.default_categories where system_key = 'loan_expense'
);

insert into public.default_categories (kind, name, icon, color, sort_order, system_key)
select 'income', 'Loan Income', 'hand-coins', '#22C55E', 65, 'loan_income'
where not exists (
  select 1 from public.default_categories where system_key = 'loan_income'
);

do $$
declare
  v_uid uuid;
begin
  for v_uid in select id from public.profiles loop
    perform public.seed_user_categories(v_uid);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Balance, totals, loan, and category triggers
-- ---------------------------------------------------------------------------

-- Write-off rows never alter account balances.
create or replace function public.apply_transaction_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE')
    and old.deleted_at is null
    and old.kind not in ('loan_writeoff_expense', 'loan_writeoff_income') then
    perform public.bump_account_balance(old.account_id, old.asset, old.user_id, -old.amount);
  end if;
  if tg_op in ('INSERT', 'UPDATE')
    and new.deleted_at is null
    and new.kind not in ('loan_writeoff_expense', 'loan_writeoff_income') then
    perform public.bump_account_balance(new.account_id, new.asset, new.user_id, new.amount);
  end if;
  return null;
end;
$$;

-- Write-off rows count toward spending (expense) and income totals and budget alerts.
create or replace function public.apply_transaction_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_counts_old boolean := tg_op in ('UPDATE', 'DELETE')
    and old.deleted_at is null
    and old.kind in ('expense', 'income', 'fee', 'loan_writeoff_expense', 'loan_writeoff_income');
  v_counts_new boolean := tg_op in ('INSERT', 'UPDATE')
    and new.deleted_at is null
    and new.kind in ('expense', 'income', 'fee', 'loan_writeoff_expense', 'loan_writeoff_income');
  v_old_kind text := case when tg_op in ('UPDATE', 'DELETE') then
    case old.kind
      when 'loan_writeoff_expense' then 'expense'
      when 'loan_writeoff_income' then 'income'
      else old.kind
    end
  end;
  v_new_kind text := case when tg_op in ('INSERT', 'UPDATE') then
    case new.kind
      when 'loan_writeoff_expense' then 'expense'
      when 'loan_writeoff_income' then 'income'
      else new.kind
    end
  end;
begin
  if tg_op = 'UPDATE' and v_counts_old = v_counts_new
    and (not v_counts_new or (
      v_old_kind = v_new_kind
      and old.category_id = new.category_id
      and old.base_amount = new.base_amount
      and public.dhaka_day(old.occurred_at) = public.dhaka_day(new.occurred_at)
    )) then
    return null;
  end if;

  if v_counts_old then
    perform public.bump_totals(
      old.user_id, old.occurred_at, old.category_id, v_old_kind, -old.base_amount
    );
  end if;
  if v_counts_new then
    perform public.bump_totals(
      new.user_id, new.occurred_at, new.category_id, v_new_kind, new.base_amount
    );
    if new.kind in ('expense', 'fee', 'loan_writeoff_expense')
      and public.dhaka_month(new.occurred_at) = public.dhaka_month(now()) then
      perform public.queue_budget_alerts(new.user_id, new.category_id);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.check_loan_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind in (
    'loan_out', 'loan_in', 'repay_in', 'repay_out',
    'interest_income', 'interest_expense',
    'loan_writeoff_expense', 'loan_writeoff_income'
  ) then
    if new.loan_id is null then
      raise exception 'Loan entry needs a loan' using errcode = '22023';
    end if;
    if (new.kind in ('loan_out', 'repay_out', 'interest_expense', 'loan_writeoff_expense') and new.amount >= 0)
      or (new.kind in ('loan_in', 'repay_in', 'interest_income', 'loan_writeoff_income') and new.amount <= 0) then
      raise exception 'Invalid amount sign' using errcode = '22023';
    end if;
  elsif new.kind = 'fee' and new.loan_id is not null then
    if new.group_id is null then
      raise exception 'Loan fee needs a group' using errcode = '22023';
    end if;
  elsif new.loan_id is not null then
    raise exception 'This entry has no loan' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.check_transaction_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  if new.kind in (
    'expense', 'income', 'fee', 'transfer_out', 'transfer_in',
    'loan_out', 'loan_in', 'repay_in', 'repay_out',
    'disburse_hold', 'disburse_out',
    'loan_writeoff_expense', 'loan_writeoff_income'
  )
    and (tg_op = 'INSERT' or new.occurred_at is distinct from old.occurred_at)
    and new.occurred_at > now() + interval '5 minutes' then
    raise exception 'Date can''t be in the future' using errcode = '22023';
  end if;

  if new.kind not in ('expense', 'income', 'fee', 'loan_writeoff_expense', 'loan_writeoff_income') then
    if new.category_id is not null then
      raise exception 'This entry has no category' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.category_id is null then
    raise exception 'Pick a category' using errcode = '22023';
  end if;

  if tg_op = 'INSERT'
    or new.category_id is distinct from old.category_id
    or new.kind is distinct from old.kind then
    select * into v_category from public.categories
    where id = new.category_id and user_id = new.user_id and deleted_at is null;
    if not found
      or v_category.kind <> (
        case when new.kind in ('income', 'loan_writeoff_income') then 'income' else 'expense' end
      ) then
      raise exception 'Unknown category' using errcode = '22023';
    end if;
    if v_category.archived_at is not null then
      raise exception 'Category is archived' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. upsert_repayment (optional close-loan write-off), writeoff_loan_remaining,
--    and delete/restore support for write-off rows
-- ---------------------------------------------------------------------------

drop function if exists public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid
);

create function public.upsert_repayment(
  p_id uuid,
  p_loan_id uuid,
  p_account_id uuid,
  p_amount text,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_source text default 'manual',
  p_fee_amount text default '0',
  p_fee_id uuid default null,
  p_close_loan boolean default false,
  p_writeoff_id uuid default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_loan public.loans;
  v_account public.accounts;
  v_existing public.transactions;
  v_fee_leg public.transactions;
  v_amount bigint;
  v_fee bigint := 0;
  v_rate numeric;
  v_kind text;
  v_signed bigint;
  v_fee_category uuid;
  v_group_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_settled bigint;
  v_shortfall bigint;
  v_wo_kind text;
  v_wo_signed bigint;
  v_wo_cat uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_loan_id is null or p_updated_at is null or p_occurred_at is null then
    raise exception 'Missing ids or timestamps' using errcode = '22023';
  end if;
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;
  if v_amount <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;

  select * into v_loan from public.loans
  where id = p_loan_id and user_id = v_uid and deleted_at is null
  for share;
  if not found then
    raise exception 'Loan no longer exists' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset <> v_loan.asset then
    raise exception 'Repayment must use a % account', v_loan.asset using errcode = '22023';
  end if;

  v_kind := case when v_loan.direction = 'lent' then 'repay_in' else 'repay_out' end;
  v_signed := case when v_loan.direction = 'lent' then v_amount else -v_amount end;

  if v_fee > 0 then
    if v_kind <> 'repay_out' then
      raise exception 'Only repayments paid can have a transaction fee' using errcode = '22023';
    end if;
    if v_account.type = 'cash' then
      raise exception 'Cash accounts can''t have a transaction fee' using errcode = '22023';
    end if;
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
  end if;

  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);

  select * into v_existing from public.transactions
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;
    if v_existing.loan_id <> p_loan_id or v_existing.kind not in ('repay_in', 'repay_out') then
      raise exception 'Invalid repayment' using errcode = '22023';
    end if;

    if v_existing.group_id is not null then
      perform 1 from public.transactions
      where group_id = v_existing.group_id and user_id = v_uid
      for update;
    end if;

    v_group_id := coalesce(v_existing.group_id, case when v_fee > 0 or p_close_loan then p_id else null end);

    update public.transactions set
      account_id = v_account.id,
      asset = v_account.asset,
      kind = v_kind,
      amount = v_signed,
      base_amount = public.to_base_at(v_signed, v_account.asset, v_rate),
      rate_to_base = v_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      group_id = v_group_id,
      updated_at = p_updated_at
    where id = p_id;

    if v_group_id is not null then
      select * into v_fee_leg from public.transactions
      where group_id = v_group_id and user_id = v_uid and kind = 'fee'
      order by deleted_at is null desc, deleted_at desc
      limit 1;

      if found then
        if v_fee > 0 then
          update public.transactions set
            account_id = v_account.id,
            asset = v_account.asset,
            amount = -v_fee,
            base_amount = public.to_base_at(-v_fee, v_account.asset, v_rate),
            rate_to_base = v_rate,
            category_id = v_fee_category,
            occurred_at = p_occurred_at,
            note = 'Repayment fee',
            loan_id = p_loan_id,
            deleted_at = null,
            updated_at = p_updated_at
          where id = v_fee_leg.id;
        elsif v_fee_leg.deleted_at is null then
          update public.transactions
          set deleted_at = p_updated_at, updated_at = p_updated_at
          where id = v_fee_leg.id;
        end if;
      elsif v_fee > 0 then
        insert into public.transactions (
          id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
          occurred_at, note, group_id, loan_id, source, created_at, updated_at
        )
        values (
          coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset, 'fee',
          -v_fee, public.to_base_at(-v_fee, v_account.asset, v_rate), v_rate, v_fee_category,
          p_occurred_at, 'Repayment fee', v_group_id, p_loan_id, coalesce(p_source, 'manual'),
          p_updated_at, p_updated_at
        );
      end if;
    end if;
  else
    v_group_id := case when v_fee > 0 or p_close_loan then p_id else null end;

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, loan_id, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_account.asset, v_kind, v_signed,
      public.to_base_at(v_signed, v_account.asset, v_rate), v_rate,
      p_occurred_at, v_note, v_group_id, p_loan_id, coalesce(p_source, 'manual'),
      p_updated_at, p_updated_at
    );

    if v_fee > 0 then
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
        occurred_at, note, group_id, loan_id, source, created_at, updated_at
      )
      values (
        coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset, 'fee',
        -v_fee, public.to_base_at(-v_fee, v_account.asset, v_rate), v_rate, v_fee_category,
        p_occurred_at, 'Repayment fee', v_group_id, p_loan_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );
    end if;
  end if;

  if p_close_loan then
    select coalesce(sum(abs(amount)), 0) into v_settled
    from public.transactions
    where loan_id = p_loan_id
      and user_id = v_uid
      and deleted_at is null
      and kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income');

    v_shortfall := v_loan.principal - v_settled;
    if v_shortfall > 0 then
      v_wo_kind := case when v_loan.direction = 'lent'
        then 'loan_writeoff_expense' else 'loan_writeoff_income' end;
      v_wo_signed := case when v_loan.direction = 'lent'
        then -v_shortfall else v_shortfall end;

      select id into v_wo_cat from public.categories
      where user_id = v_uid
        and system_key = (case when v_loan.direction = 'lent' then 'loan_expense' else 'loan_income' end)
        and deleted_at is null;
      if not found then
        raise exception 'Loan write-off category is missing' using errcode = '55000';
      end if;

      v_group_id := coalesce(v_group_id, p_id);
      update public.transactions
      set group_id = v_group_id
      where id = p_id and group_id is null;

      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
        occurred_at, note, group_id, loan_id, source, created_at, updated_at
      )
      values (
        coalesce(p_writeoff_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset,
        v_wo_kind, v_wo_signed, public.to_base_at(v_wo_signed, v_account.asset, v_rate),
        v_rate, v_wo_cat, p_occurred_at,
        coalesce(v_note, case when v_loan.direction = 'lent'
          then 'Loan closed (write-off)' else 'Loan closed (forgiven)' end),
        v_group_id, p_loan_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
      );
    end if;
  end if;

  return true;
end;
$$;

revoke execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid, boolean, uuid
) from public, anon;
grant execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid, boolean, uuid
) to authenticated;

-- Closes a loan by writing off its remaining balance as Loan Expense (lent) or Loan Income
-- (borrowed) without altering any account balance.
create function public.writeoff_loan_remaining(
  p_id uuid,
  p_loan_id uuid,
  p_account_id uuid,
  p_occurred_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_source text default 'manual'
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_loan public.loans;
  v_account public.accounts;
  v_settled bigint;
  v_shortfall bigint;
  v_kind text;
  v_signed bigint;
  v_cat uuid;
  v_rate numeric;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_loan_id is null or p_updated_at is null or p_occurred_at is null then
    raise exception 'Missing ids or timestamps' using errcode = '22023';
  end if;

  select * into v_loan from public.loans
  where id = p_loan_id and user_id = v_uid and deleted_at is null
  for update;
  if not found then
    raise exception 'Loan no longer exists' using errcode = '22023';
  end if;

  select coalesce(sum(abs(amount)), 0) into v_settled
  from public.transactions
  where loan_id = p_loan_id
    and user_id = v_uid
    and deleted_at is null
    and kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income');

  v_shortfall := v_loan.principal - v_settled;
  if v_shortfall <= 0 then
    return false;
  end if;

  if coalesce(p_account_id, v_loan.account_id) is not null then
    select * into v_account from public.accounts
    where id = coalesce(p_account_id, v_loan.account_id)
      and user_id = v_uid
      and deleted_at is null
      and asset = v_loan.asset;
  end if;
  if not found then
    select * into v_account from public.accounts
    where user_id = v_uid and deleted_at is null and asset = v_loan.asset
    order by archived_at is not null, sort_order, created_at
    limit 1;
  end if;
  if not found then
    raise exception 'No matching % account found', v_loan.asset using errcode = '22023';
  end if;

  v_kind := case when v_loan.direction = 'lent'
    then 'loan_writeoff_expense' else 'loan_writeoff_income' end;
  v_signed := case when v_loan.direction = 'lent'
    then -v_shortfall else v_shortfall end;

  select id into v_cat from public.categories
  where user_id = v_uid
    and system_key = (case when v_loan.direction = 'lent' then 'loan_expense' else 'loan_income' end)
    and deleted_at is null;
  if not found then
    raise exception 'Loan write-off category is missing' using errcode = '55000';
  end if;

  v_rate := public.resolve_rate_to_base(v_loan.asset, p_rate_to_base);

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
    occurred_at, note, loan_id, source, created_at, updated_at
  )
  values (
    p_id, v_uid, v_account.id, v_account.asset, v_kind, v_signed,
    public.to_base_at(v_signed, v_account.asset, v_rate), v_rate, v_cat,
    p_occurred_at,
    coalesce(v_note, case when v_loan.direction = 'lent'
      then 'Loan closed (write-off)' else 'Loan closed (forgiven)' end),
    p_loan_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
  );

  return true;
end;
$$;

revoke execute on function public.writeoff_loan_remaining(
  uuid, uuid, uuid, timestamptz, text, timestamptz, text, text
) from public, anon;
grant execute on function public.writeoff_loan_remaining(
  uuid, uuid, uuid, timestamptz, text, timestamptz, text, text
) to authenticated;

create or replace function public.delete_repayment(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tx public.transactions;
begin
  select * into v_tx from public.transactions
  where id = p_id
    and user_id = v_uid
    and kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income')
  for update;

  if not found or v_tx.deleted_at is not null or v_tx.updated_at >= p_updated_at then
    return false;
  end if;

  if v_tx.group_id is not null then
    perform 1 from public.transactions
    where group_id = v_tx.group_id and user_id = v_uid
    for update;

    update public.transactions
    set deleted_at = p_updated_at, updated_at = p_updated_at
    where group_id = v_tx.group_id and user_id = v_uid and deleted_at is null;
  else
    update public.transactions
    set deleted_at = p_updated_at, updated_at = p_updated_at
    where id = p_id;
  end if;

  return true;
end;
$$;

create or replace function public.restore_repayment(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tx public.transactions;
begin
  select * into v_tx from public.transactions
  where id = p_id
    and user_id = v_uid
    and kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income')
  for update;

  if not found or v_tx.deleted_at is null or v_tx.updated_at >= p_updated_at then
    return false;
  end if;

  if v_tx.group_id is not null then
    perform 1 from public.transactions
    where group_id = v_tx.group_id and user_id = v_uid
    for update;

    update public.transactions
    set deleted_at = null, updated_at = p_updated_at
    where group_id = v_tx.group_id and user_id = v_uid and deleted_at = v_tx.deleted_at;
  else
    update public.transactions
    set deleted_at = null, updated_at = p_updated_at
    where id = p_id;
  end if;

  return true;
end;
$$;
