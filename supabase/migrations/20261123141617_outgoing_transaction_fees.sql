-- Outgoing non-cash transaction fees for expenses (F8/F9), loans lent (F28), and repayments paid
-- (F29). Follows docs/system-design.md sections 4.4, 4.6, 7 and 11.
-- Fees are recorded as linked `fee` rows on the same account under the user's `fees` system
-- category ("Fees & Charges"), sharing `group_id` with their parent row (and `loan_id` for loans
-- and repayments) so editing, deleting and restoring stay atomic.

-- ---------------------------------------------------------------------------
-- 1. Allow `fee` rows to carry `loan_id` (when linked to a loan_out or repay_out row).
-- ---------------------------------------------------------------------------

create or replace function public.check_loan_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind in ('loan_out', 'loan_in', 'repay_in', 'repay_out', 'interest_income', 'interest_expense') then
    if new.loan_id is null then
      raise exception 'Loan entry needs a loan' using errcode = '22023';
    end if;
    if (new.kind in ('loan_out', 'repay_out', 'interest_expense') and new.amount >= 0)
      or (new.kind in ('loan_in', 'repay_in', 'interest_income') and new.amount <= 0) then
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

-- ---------------------------------------------------------------------------
-- 2. upsert_transaction, delete_transaction, restore_transaction (expense fees)
-- ---------------------------------------------------------------------------

drop function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text
);

create function public.upsert_transaction(
  p_id uuid,
  p_kind text,
  p_account_id uuid,
  p_amount text,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_note text,
  p_tags text[],
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_source text default 'manual',
  p_fee_amount text default '0',
  p_fee_id uuid default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_existing public.transactions;
  v_fee_leg public.transactions;
  v_amount bigint;
  v_fee bigint := 0;
  v_rate numeric;
  v_base bigint;
  v_fee_category uuid;
  v_group_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_kind not in ('expense', 'income') then
    raise exception 'Invalid transaction type' using errcode = '22023';
  end if;
  -- Separate checks: SQL doesn't promise to short-circuit before the cast.
  if p_amount is null or p_amount !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_amount::bigint = 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'Add a note' using errcode = '22023';
  end if;
  if p_updated_at is null or p_occurred_at is null then
    raise exception 'Missing timestamps' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  if v_fee > 0 then
    if p_kind <> 'expense' then
      raise exception 'Only expenses can have a transaction fee' using errcode = '22023';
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

  v_amount := case when p_kind = 'expense' then -p_amount::bigint else p_amount::bigint end;
  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);
  v_base := public.to_base_at(v_amount, v_account.asset, v_rate);

  select * into v_existing from public.transactions
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.kind not in ('expense', 'income') then
      raise exception 'This entry can''t be edited here' using errcode = '22023';
    end if;
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;

    if v_existing.group_id is not null then
      perform 1 from public.transactions
      where group_id = v_existing.group_id and user_id = v_uid
      for update;
    end if;

    v_group_id := coalesce(v_existing.group_id, case when v_fee > 0 then p_id else null end);

    update public.transactions set
      kind = p_kind,
      account_id = v_account.id,
      asset = v_account.asset,
      amount = v_amount,
      base_amount = v_base,
      rate_to_base = v_rate,
      category_id = p_category_id,
      occurred_at = p_occurred_at,
      note = nullif(trim(p_note), ''),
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
            note = 'Transaction fee',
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
          occurred_at, note, group_id, source, created_at, updated_at
        )
        values (
          coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset, 'fee',
          -v_fee, public.to_base_at(-v_fee, v_account.asset, v_rate), v_rate, v_fee_category,
          p_occurred_at, 'Transaction fee', v_group_id, coalesce(p_source, 'manual'),
          p_updated_at, p_updated_at
        );
      end if;
    end if;
  else
    v_group_id := case when v_fee > 0 then p_id else null end;

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
      occurred_at, note, group_id, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_account.asset, p_kind, v_amount, v_base, v_rate, p_category_id,
      p_occurred_at, nullif(trim(p_note), ''), v_group_id, coalesce(p_source, 'manual'),
      p_updated_at, p_updated_at
    );

    if v_fee > 0 then
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
        occurred_at, note, group_id, source, created_at, updated_at
      )
      values (
        coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset, 'fee',
        -v_fee, public.to_base_at(-v_fee, v_account.asset, v_rate), v_rate, v_fee_category,
        p_occurred_at, 'Transaction fee', v_group_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );
    end if;
  end if;

  perform public.set_transaction_tags(p_id, p_tags, p_updated_at);
  return true;
end;
$$;

revoke execute on function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text, text, uuid
) from public, anon;
grant execute on function public.upsert_transaction(
  uuid, text, uuid, text, uuid, timestamptz, text, text[], timestamptz, text, text, text, uuid
) to authenticated;

-- Soft-deletes an expense/income row and its linked fee leg (if any) with one `deleted_at`.
-- Accepts either the expense/income id or its linked fee leg's id.
create or replace function public.delete_transaction(p_id uuid, p_updated_at timestamptz)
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
  where id = p_id and user_id = v_uid
  for update;

  if not found then
    return false;
  end if;

  if v_tx.kind = 'fee' and v_tx.group_id is not null and v_tx.loan_id is null then
    select * into v_tx from public.transactions
    where group_id = v_tx.group_id and user_id = v_uid and kind in ('expense', 'income')
    for update;
    if not found then
      return false;
    end if;
  end if;

  if v_tx.kind not in ('expense', 'income')
    or v_tx.deleted_at is not null
    or v_tx.updated_at >= p_updated_at then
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
    where id = v_tx.id;
  end if;

  return true;
end;
$$;

-- Undo of delete_transaction: brings back the expense/income and any fee deleted with it.
create or replace function public.restore_transaction(p_id uuid, p_updated_at timestamptz)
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
  where id = p_id and user_id = v_uid
  for update;

  if not found then
    return false;
  end if;

  if v_tx.kind = 'fee' and v_tx.group_id is not null and v_tx.loan_id is null then
    select * into v_tx from public.transactions
    where group_id = v_tx.group_id and user_id = v_uid and kind in ('expense', 'income')
    for update;
    if not found then
      return false;
    end if;
  end if;

  if v_tx.kind not in ('expense', 'income')
    or v_tx.deleted_at is null
    or v_tx.updated_at >= p_updated_at then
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
    where id = v_tx.id;
  end if;

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. upsert_loan (optional fee when lending from a non-cash account)
-- ---------------------------------------------------------------------------

drop function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text
);

create function public.upsert_loan(
  p_id uuid,
  p_tx_id uuid,
  p_contact_id uuid,
  p_direction text,
  p_account_id uuid,
  p_principal text,
  p_opened_at timestamptz,
  p_due_at timestamptz,
  p_note text,
  p_updated_at timestamptz,
  p_rate_to_base text default null,
  p_source text default 'manual',
  p_fee_amount text default '0',
  p_fee_id uuid default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_contact public.contacts;
  v_account public.accounts;
  v_loan public.loans;
  v_principal_tx public.transactions;
  v_fee_leg public.transactions;
  v_principal bigint;
  v_fee bigint := 0;
  v_rate numeric;
  v_signed bigint;
  v_tx_kind text;
  v_fee_category uuid;
  v_group_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_has_repayments boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_tx_id is null or p_updated_at is null or p_opened_at is null then
    raise exception 'Missing ids or timestamps' using errcode = '22023';
  end if;
  if p_direction not in ('lent', 'borrowed') then
    raise exception 'Invalid loan direction' using errcode = '22023';
  end if;
  if p_principal is null or p_principal !~ '^\d{1,18}$' then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_principal := p_principal::bigint;
  if v_principal <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;

  select * into v_contact from public.contacts
  where id = p_contact_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Pick a contact' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset not in ('BDT', 'USD') then
    raise exception 'Loans support BDT and USD accounts only' using errcode = '22023';
  end if;

  if v_fee > 0 then
    if p_direction <> 'lent' then
      raise exception 'Only lent loans can have a transaction fee' using errcode = '22023';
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
  v_tx_kind := case when p_direction = 'lent' then 'loan_out' else 'loan_in' end;
  v_signed := case when p_direction = 'lent' then -v_principal else v_principal end;

  select * into v_loan from public.loans
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_loan.updated_at >= p_updated_at or v_loan.deleted_at is not null then
      return false;
    end if;

    -- Lock every transaction of this loan while editing.
    perform 1 from public.transactions
    where loan_id = p_id and user_id = v_uid
    for update;

    if v_account.asset <> v_loan.asset then
      select exists (
        select 1 from public.transactions
        where loan_id = p_id and user_id = v_uid
          and kind in ('repay_in', 'repay_out') and deleted_at is null
      ) into v_has_repayments;
      if v_has_repayments then
        raise exception 'Delete repayments before changing currency' using errcode = '22023';
      end if;
    end if;

    select * into v_principal_tx from public.transactions
    where loan_id = p_id and user_id = v_uid
      and kind in ('loan_out', 'loan_in') and deleted_at is null
    limit 1;

    v_group_id := coalesce(
      v_principal_tx.group_id,
      case when v_fee > 0 and v_principal_tx.id is not null then v_principal_tx.id else null end
    );

    update public.loans set
      contact_id = v_contact.id,
      direction = p_direction,
      account_id = v_account.id,
      asset = v_account.asset,
      principal = v_principal,
      opened_at = p_opened_at,
      due_at = p_due_at,
      note = v_note,
      updated_at = p_updated_at
    where id = p_id;

    if v_principal_tx.id is not null then
      update public.transactions set
        account_id = v_account.id,
        asset = v_account.asset,
        kind = v_tx_kind,
        amount = v_signed,
        base_amount = public.to_base_at(v_signed, v_account.asset, v_rate),
        rate_to_base = v_rate,
        occurred_at = p_opened_at,
        note = v_note,
        group_id = v_group_id,
        updated_at = p_updated_at
      where id = v_principal_tx.id;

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
              occurred_at = p_opened_at,
              note = 'Loan fee',
              loan_id = p_id,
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
            p_opened_at, 'Loan fee', v_group_id, p_id, coalesce(p_source, 'manual'),
            p_updated_at, p_updated_at
          );
        end if;
      end if;
    end if;

    if p_direction <> v_loan.direction then
      update public.transactions set
        kind = case when p_direction = 'lent' then 'repay_in' else 'repay_out' end,
        amount = -amount,
        base_amount = -base_amount,
        updated_at = p_updated_at
      where loan_id = p_id and user_id = v_uid
        and kind in ('repay_in', 'repay_out') and deleted_at is null;

      -- Flipping borrowed -> lent turns outgoing repayments into incoming ones, which have no fee.
      if p_direction = 'lent' then
        update public.transactions
        set deleted_at = p_updated_at, updated_at = p_updated_at
        where loan_id = p_id and user_id = v_uid and kind = 'fee'
          and group_id is distinct from v_group_id
          and deleted_at is null;
      end if;
    end if;
  else
    v_group_id := case when v_fee > 0 then p_tx_id else null end;

    insert into public.loans (
      id, user_id, contact_id, direction, account_id, asset, principal,
      opened_at, due_at, note, created_at, updated_at
    )
    values (
      p_id, v_uid, v_contact.id, p_direction, v_account.id, v_account.asset, v_principal,
      p_opened_at, p_due_at, v_note, p_updated_at, p_updated_at
    );

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, loan_id, source, created_at, updated_at
    )
    values (
      p_tx_id, v_uid, v_account.id, v_account.asset, v_tx_kind, v_signed,
      public.to_base_at(v_signed, v_account.asset, v_rate), v_rate,
      p_opened_at, v_note, v_group_id, p_id, coalesce(p_source, 'manual'),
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
        p_opened_at, 'Loan fee', v_group_id, p_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );
    end if;
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text,
  text, uuid
) from public, anon;
grant execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text,
  text, uuid
) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. upsert_repayment, delete_repayment, restore_repayment (repay_out fees)
-- ---------------------------------------------------------------------------

drop function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text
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
  p_fee_id uuid default null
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

    v_group_id := coalesce(v_existing.group_id, case when v_fee > 0 then p_id else null end);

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
    v_group_id := case when v_fee > 0 then p_id else null end;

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
  return true;
end;
$$;

revoke execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid
) from public, anon;
grant execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text, text, uuid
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
  where id = p_id and user_id = v_uid and kind in ('repay_in', 'repay_out')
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
  where id = p_id and user_id = v_uid and kind in ('repay_in', 'repay_out')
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

-- ---------------------------------------------------------------------------
-- 5. list_transactions: expose `group_kind` for `fee` rows so Activity knows
--    which parent kind (expense, transfer_out, trade_out, loan_out, repay_out)
--    owns each fee without guessing from note text.
-- ---------------------------------------------------------------------------

drop function public.list_transactions(
  timestamptz, timestamptz, text[], uuid[], uuid[], uuid[], text, text, text, timestamptz, uuid, integer
);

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
  realized_pnl_base text,
  category_id uuid,
  occurred_at timestamptz,
  note text,
  source text,
  updated_at timestamptz,
  group_id uuid,
  group_kind text,
  loan_id uuid,
  peer_account_id uuid,
  peer_asset text,
  peer_amount text,
  tags jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    t.id, t.kind, t.account_id, t.asset, t.amount::text, t.base_amount::text,
    t.rate_to_base::text, t.realized_pnl_base::text, t.category_id, t.occurred_at, t.note,
    t.source, t.updated_at, t.group_id, owner.kind, t.loan_id, peer.account_id, peer.asset,
    peer.amount::text,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by lower(g.name))
      from public.transaction_tags tt
      join public.tags g on g.id = tt.tag_id
      where tt.transaction_id = t.id and tt.deleted_at is null and g.deleted_at is null
    ), '[]'::jsonb)
  from public.transactions t
  left join lateral (
    select p.account_id, p.asset, p.amount
    from public.transactions p
    where t.kind in ('transfer_out', 'transfer_in', 'trade_out', 'trade_in')
      and p.user_id = t.user_id
      and p.group_id = t.group_id
      and p.deleted_at is null
      and p.kind = case t.kind
        when 'transfer_out' then 'transfer_in'
        when 'transfer_in' then 'transfer_out'
        when 'trade_out' then 'trade_in'
        when 'trade_in' then 'trade_out'
      end
    limit 1
  ) peer on true
  left join lateral (
    select o.kind
    from public.transactions o
    where t.kind = 'fee'
      and t.group_id is not null
      and o.user_id = t.user_id
      and o.group_id = t.group_id
      and o.deleted_at is null
      and o.kind <> 'fee'
    order by o.kind in ('expense', 'transfer_out', 'trade_out', 'loan_out', 'repay_out') desc
    limit 1
  ) owner on true
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.occurred_at >= p_start
    and t.occurred_at < p_end
    and (p_kinds is null or t.kind = any (p_kinds))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (
      t.kind not in ('transfer_in', 'trade_in')
      or peer.account_id is null
      or (p_account_ids is not null and peer.account_id <> all (p_account_ids))
    )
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
