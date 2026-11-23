-- Optional source account on loans (F28): allows recording pre-existing/past loans with
-- `account_id = null` ("None") so no account balance changes and no principal ledger row is
-- created. Repayments still link to an account matching `loans.asset`.
-- Follows docs/system-design.md sections 4.4, 4.6, 7 and 11.

alter table public.loans
  alter column account_id drop not null;

drop function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text,
  text, uuid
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
  p_fee_id uuid default null,
  p_asset text default null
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
  v_asset text;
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

  if p_account_id is not null then
    select * into v_account from public.accounts
    where id = p_account_id and user_id = v_uid and deleted_at is null;
    if not found then
      raise exception 'Unknown account' using errcode = '22023';
    end if;
    if v_account.asset not in ('BDT', 'USD') then
      raise exception 'Loans support BDT and USD accounts only' using errcode = '22023';
    end if;
    v_asset := v_account.asset;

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

    v_rate := public.resolve_rate_to_base(v_asset, p_rate_to_base);
  else
    v_asset := coalesce(nullif(upper(trim(coalesce(p_asset, ''))), ''), 'BDT');
    if v_asset not in ('BDT', 'USD') then
      raise exception 'Loans support BDT and USD only' using errcode = '22023';
    end if;
    if v_fee > 0 then
      raise exception 'Transaction fee requires a non-cash account' using errcode = '22023';
    end if;
  end if;

  v_tx_kind := case when p_direction = 'lent' then 'loan_out' else 'loan_in' end;
  v_signed := case when p_direction = 'lent' then -v_principal else v_principal end;

  select * into v_loan from public.loans
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_loan.updated_at >= p_updated_at or v_loan.deleted_at is not null then
      return false;
    end if;

    perform 1 from public.transactions
    where loan_id = p_id and user_id = v_uid
    for update;

    if v_asset <> v_loan.asset then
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
      and kind in ('loan_out', 'loan_in')
    order by deleted_at is null desc, deleted_at desc
    limit 1;

    update public.loans set
      contact_id = v_contact.id,
      direction = p_direction,
      account_id = p_account_id,
      asset = v_asset,
      principal = v_principal,
      opened_at = p_opened_at,
      due_at = p_due_at,
      note = v_note,
      updated_at = p_updated_at
    where id = p_id;

    if p_account_id is null then
      -- Switching to "None" soft-deletes any existing principal row and its fee leg.
      if v_principal_tx.id is not null and v_principal_tx.deleted_at is null then
        update public.transactions
        set deleted_at = p_updated_at, updated_at = p_updated_at
        where id = v_principal_tx.id;

        if v_principal_tx.group_id is not null then
          update public.transactions
          set deleted_at = p_updated_at, updated_at = p_updated_at
          where group_id = v_principal_tx.group_id and user_id = v_uid
            and kind = 'fee' and deleted_at is null;
        end if;
      end if;
    elsif v_principal_tx.id is not null then
      v_group_id := coalesce(
        v_principal_tx.group_id,
        case when v_fee > 0 then v_principal_tx.id else null end
      );

      update public.transactions set
        account_id = v_account.id,
        asset = v_asset,
        kind = v_tx_kind,
        amount = v_signed,
        base_amount = public.to_base_at(v_signed, v_asset, v_rate),
        rate_to_base = v_rate,
        occurred_at = p_opened_at,
        note = v_note,
        group_id = v_group_id,
        deleted_at = null,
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
              asset = v_asset,
              amount = -v_fee,
              base_amount = public.to_base_at(-v_fee, v_asset, v_rate),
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
            coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_asset, 'fee',
            -v_fee, public.to_base_at(-v_fee, v_asset, v_rate), v_rate, v_fee_category,
            p_opened_at, 'Loan fee', v_group_id, p_id, coalesce(p_source, 'manual'),
            p_updated_at, p_updated_at
          );
        end if;
      end if;
    else
      -- Loan previously had no account ("None"); now creating its principal ledger row.
      v_group_id := case when v_fee > 0 then p_tx_id else null end;

      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
        occurred_at, note, group_id, loan_id, source, created_at, updated_at
      )
      values (
        p_tx_id, v_uid, v_account.id, v_asset, v_tx_kind, v_signed,
        public.to_base_at(v_signed, v_asset, v_rate), v_rate,
        p_opened_at, v_note, v_group_id, p_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );

      if v_fee > 0 then
        insert into public.transactions (
          id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
          occurred_at, note, group_id, loan_id, source, created_at, updated_at
        )
        values (
          coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_asset, 'fee',
          -v_fee, public.to_base_at(-v_fee, v_asset, v_rate), v_rate, v_fee_category,
          p_opened_at, 'Loan fee', v_group_id, p_id, coalesce(p_source, 'manual'),
          p_updated_at, p_updated_at
        );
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

      if p_direction = 'lent' then
        update public.transactions
        set deleted_at = p_updated_at, updated_at = p_updated_at
        where loan_id = p_id and user_id = v_uid and kind = 'fee'
          and group_id is distinct from v_group_id
          and deleted_at is null;
      end if;
    end if;
  else
    insert into public.loans (
      id, user_id, contact_id, direction, account_id, asset, principal,
      opened_at, due_at, note, created_at, updated_at
    )
    values (
      p_id, v_uid, v_contact.id, p_direction, p_account_id, v_asset, v_principal,
      p_opened_at, p_due_at, v_note, p_updated_at, p_updated_at
    );

    if p_account_id is not null then
      v_group_id := case when v_fee > 0 then p_tx_id else null end;

      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
        occurred_at, note, group_id, loan_id, source, created_at, updated_at
      )
      values (
        p_tx_id, v_uid, v_account.id, v_asset, v_tx_kind, v_signed,
        public.to_base_at(v_signed, v_asset, v_rate), v_rate,
        p_opened_at, v_note, v_group_id, p_id, coalesce(p_source, 'manual'),
        p_updated_at, p_updated_at
      );

      if v_fee > 0 then
        insert into public.transactions (
          id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base, category_id,
          occurred_at, note, group_id, loan_id, source, created_at, updated_at
        )
        values (
          coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_asset, 'fee',
          -v_fee, public.to_base_at(-v_fee, v_asset, v_rate), v_rate, v_fee_category,
          p_opened_at, 'Loan fee', v_group_id, p_id, coalesce(p_source, 'manual'),
          p_updated_at, p_updated_at
        );
      end if;
    end if;
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text,
  text, uuid, text
) from public, anon;
grant execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text,
  text, uuid, text
) to authenticated;
