-- Cross-currency (BDT <-> USD) loan repayments & write-offs (F29, F51; docs/system-design.md 4.4, 4.6, 11).
-- Adds `transactions.loan_amount` (unsigned minor units in `loans.asset`) when a repayment or fallback
-- write-off settles a loan in a different currency from the transaction's account.
-- `transactions.amount` remains in `transactions.asset` (= `accounts.asset`) for account balance triggers.

alter table public.transactions
  add column if not exists loan_amount bigint;

alter table public.transactions
  drop constraint if exists transactions_loan_amount_check;

alter table public.transactions
  add constraint transactions_loan_amount_check
  check (loan_amount is null or loan_amount > 0);

-- ---------------------------------------------------------------------------
-- 1. upsert_repayment: support BDT <-> USD cross-currency repayments
-- ---------------------------------------------------------------------------

drop function if exists public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid, boolean, uuid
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
  p_writeoff_id uuid default null,
  p_loan_amount text default null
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
  v_loan_amount bigint := null;
  v_fee bigint := 0;
  v_fx numeric;
  v_rate numeric;
  v_kind text;
  v_signed bigint;
  v_fee_category uuid;
  v_group_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_settled bigint;
  v_shortfall bigint;
  v_wo_kind text;
  v_wo_account public.accounts;
  v_wo_amount bigint;
  v_wo_signed bigint;
  v_wo_loan_amount bigint;
  v_wo_rate numeric;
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

  if v_account.asset not in ('BDT', 'USD') or v_loan.asset not in ('BDT', 'USD') then
    raise exception 'Repayments only support BDT and USD accounts' using errcode = '22023';
  end if;

  if v_account.asset <> v_loan.asset then
    v_fx := public.resolve_rate_to_base('USD', p_rate_to_base);
    if p_loan_amount is not null and p_loan_amount <> '' then
      if p_loan_amount !~ '^\d{1,18}$' then
        raise exception 'Invalid loan amount' using errcode = '22023';
      end if;
      v_loan_amount := p_loan_amount::bigint;
      if v_loan_amount <= 0 then
        raise exception 'Loan amount must be positive' using errcode = '22023';
      end if;
    else
      if v_account.asset = 'BDT' then
        v_loan_amount := round(v_amount::numeric / v_fx)::bigint;
      else
        v_loan_amount := round(v_amount::numeric * v_fx)::bigint;
      end if;
      if v_loan_amount is null or v_loan_amount <= 0 then
        raise exception 'Converted loan amount must be positive' using errcode = '22023';
      end if;
    end if;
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

  v_rate := public.resolve_rate_to_base(
    v_account.asset,
    case when v_account.asset = 'BDT' then null else p_rate_to_base end
  );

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
      loan_amount = v_loan_amount,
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
      id, user_id, account_id, asset, kind, amount, loan_amount, base_amount, rate_to_base,
      occurred_at, note, group_id, loan_id, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_account.asset, v_kind, v_signed, v_loan_amount,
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
    select coalesce(sum(coalesce(loan_amount, abs(amount))), 0) into v_settled
    from public.transactions
    where loan_id = p_loan_id
      and user_id = v_uid
      and deleted_at is null
      and kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income');

    v_shortfall := v_loan.principal - v_settled;
    if v_shortfall > 0 then
      v_wo_kind := case when v_loan.direction = 'lent'
        then 'loan_writeoff_expense' else 'loan_writeoff_income' end;

      select id into v_wo_cat from public.categories
      where user_id = v_uid
        and system_key = (case when v_loan.direction = 'lent' then 'loan_expense' else 'loan_income' end)
        and deleted_at is null;
      if not found then
        raise exception 'Loan write-off category is missing' using errcode = '55000';
      end if;

      if v_account.asset = v_loan.asset then
        v_wo_account := v_account;
        v_wo_amount := v_shortfall;
        v_wo_loan_amount := null;
        v_wo_rate := v_rate;
      else
        if v_loan.account_id is not null then
          select * into v_wo_account from public.accounts
          where id = v_loan.account_id
            and user_id = v_uid
            and deleted_at is null
            and asset = v_loan.asset;
        end if;
        if not found then
          select * into v_wo_account from public.accounts
          where user_id = v_uid and deleted_at is null and asset = v_loan.asset
          order by archived_at is not null, sort_order, created_at
          limit 1;
        end if;

        if found then
          v_wo_amount := v_shortfall;
          v_wo_loan_amount := null;
          v_wo_rate := public.resolve_rate_to_base(
            v_loan.asset,
            case when v_loan.asset = 'BDT' then null else p_rate_to_base end
          );
        else
          v_wo_account := v_account;
          v_wo_loan_amount := v_shortfall;
          if v_account.asset = 'BDT' then
            v_wo_amount := greatest(1, round(v_shortfall::numeric * v_fx)::bigint);
          else
            v_wo_amount := greatest(1, round(v_shortfall::numeric / v_fx)::bigint);
          end if;
          v_wo_rate := v_rate;
        end if;
      end if;

      v_wo_signed := case when v_loan.direction = 'lent'
        then -v_wo_amount else v_wo_amount end;

      v_group_id := coalesce(v_group_id, p_id);
      update public.transactions
      set group_id = v_group_id
      where id = p_id and group_id is null;

      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, loan_amount, base_amount, rate_to_base, category_id,
        occurred_at, note, group_id, loan_id, source, created_at, updated_at
      )
      values (
        coalesce(p_writeoff_id, gen_random_uuid()), v_uid, v_wo_account.id, v_wo_account.asset,
        v_wo_kind, v_wo_signed, v_wo_loan_amount,
        public.to_base_at(v_wo_signed, v_wo_account.asset, v_wo_rate),
        v_wo_rate, v_wo_cat, p_occurred_at,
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
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid, boolean, uuid, text
) from public, anon;
grant execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid, boolean, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. writeoff_loan_remaining: support loan_amount and fallback account
-- ---------------------------------------------------------------------------

create or replace function public.writeoff_loan_remaining(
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
  v_amount bigint;
  v_loan_amount bigint := null;
  v_signed bigint;
  v_cat uuid;
  v_fx numeric;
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

  select coalesce(sum(coalesce(loan_amount, abs(amount))), 0) into v_settled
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
  if not found and p_account_id is not null then
    select * into v_account from public.accounts
    where id = p_account_id
      and user_id = v_uid
      and deleted_at is null
      and asset in ('BDT', 'USD');
  end if;
  if not found then
    select * into v_account from public.accounts
    where user_id = v_uid and deleted_at is null and asset in ('BDT', 'USD')
    order by archived_at is not null, sort_order, created_at
    limit 1;
  end if;
  if not found then
    raise exception 'No matching % account found', v_loan.asset using errcode = '22023';
  end if;

  if v_account.asset = v_loan.asset then
    v_amount := v_shortfall;
    v_loan_amount := null;
    v_rate := public.resolve_rate_to_base(
      v_account.asset,
      case when v_account.asset = 'BDT' then null else p_rate_to_base end
    );
  else
    v_fx := public.resolve_rate_to_base('USD', p_rate_to_base);
    v_loan_amount := v_shortfall;
    if v_account.asset = 'BDT' then
      v_amount := greatest(1, round(v_shortfall::numeric * v_fx)::bigint);
    else
      v_amount := greatest(1, round(v_shortfall::numeric / v_fx)::bigint);
    end if;
    v_rate := public.resolve_rate_to_base(
      v_account.asset,
      case when v_account.asset = 'BDT' then null else p_rate_to_base end
    );
  end if;

  v_kind := case when v_loan.direction = 'lent'
    then 'loan_writeoff_expense' else 'loan_writeoff_income' end;
  v_signed := case when v_loan.direction = 'lent'
    then -v_amount else v_amount end;

  select id into v_cat from public.categories
  where user_id = v_uid
    and system_key = (case when v_loan.direction = 'lent' then 'loan_expense' else 'loan_income' end)
    and deleted_at is null;
  if not found then
    raise exception 'Loan write-off category is missing' using errcode = '55000';
  end if;

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, loan_amount, base_amount, rate_to_base, category_id,
    occurred_at, note, loan_id, source, created_at, updated_at
  )
  values (
    p_id, v_uid, v_account.id, v_account.asset, v_kind, v_signed, v_loan_amount,
    public.to_base_at(v_signed, v_account.asset, v_rate), v_rate, v_cat,
    p_occurred_at,
    coalesce(v_note, case when v_loan.direction = 'lent'
      then 'Loan closed (write-off)' else 'Loan closed (forgiven)' end),
    p_loan_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
  );

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. delete_contact: count loan_amount & write-off rows for open loan check
-- ---------------------------------------------------------------------------

create or replace function public.delete_contact(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_contact public.contacts;
  v_has_open boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_updated_at is null then
    raise exception 'Missing id or updated_at' using errcode = '22023';
  end if;

  select * into v_contact from public.contacts
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_contact.deleted_at is not null or v_contact.updated_at >= p_updated_at then
    return false;
  end if;

  select exists (
    select 1
    from public.loans l
    where l.user_id = v_uid
      and l.contact_id = p_id
      and l.deleted_at is null
      and l.principal > coalesce((
        select sum(coalesce(t.loan_amount, abs(t.amount)))
        from public.transactions t
        where t.user_id = v_uid
          and t.loan_id = l.id
          and t.kind in ('repay_in', 'repay_out', 'loan_writeoff_expense', 'loan_writeoff_income')
          and t.deleted_at is null
      ), 0)
  ) into v_has_open;

  if v_has_open then
    raise exception 'Settle or delete open loans before removing this contact' using errcode = '22023';
  end if;

  update public.contacts
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where id = p_id;
  return true;
end;
$$;
