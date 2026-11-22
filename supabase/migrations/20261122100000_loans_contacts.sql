-- Loans and contacts (F27 Contacts, F28 Loan records, F29 Repayments, due dates and reminders).
-- Follows docs/system-design.md 4.4 (loan/repayment ledger rows, transactions.loan_id) and
-- 4.6 (contacts, loans, loan_reminder_log).

-- ---------------------------------------------------------------------------
-- contacts (4.6): people you lend to or borrow from (F27).
-- ---------------------------------------------------------------------------

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  phone text check (phone is null or char_length(trim(phone)) between 1 and 32),
  source text not null default 'manual' check (source in ('manual', 'phone')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index contacts_user_name on public.contacts (user_id, lower(name))
  where deleted_at is null;
create index contacts_user_seq on public.contacts (user_id, server_seq);

create trigger contacts_server_seq
  before insert or update on public.contacts
  for each row execute function public.set_server_seq();

alter table public.contacts enable row level security;

create policy "contacts: select own" on public.contacts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "contacts: insert own" on public.contacts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "contacts: update own" on public.contacts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "contacts: delete own" on public.contacts
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- loans (4.6): separate entry per loan; status is derived from repayments (F28, F29).
-- ---------------------------------------------------------------------------

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid not null references public.contacts (id),
  direction text not null check (direction in ('lent', 'borrowed')),
  account_id uuid not null references public.accounts (id),
  asset text not null references public.assets (code),
  principal bigint not null check (principal > 0),
  opened_at timestamptz not null default now(),
  due_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  -- Reserved for v1.1 loan interest (F43).
  interest jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index loans_user_opened on public.loans (user_id, opened_at desc)
  where deleted_at is null;
create index loans_user_contact on public.loans (user_id, contact_id)
  where deleted_at is null;
create index loans_user_due on public.loans (user_id, due_at)
  where deleted_at is null and due_at is not null;
create index loans_user_seq on public.loans (user_id, server_seq);

create trigger loans_server_seq
  before insert or update on public.loans
  for each row execute function public.set_server_seq();

alter table public.loans enable row level security;

create policy "loans: select own" on public.loans
  for select to authenticated using (user_id = (select auth.uid()));
create policy "loans: insert own" on public.loans
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "loans: update own" on public.loans
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "loans: delete own" on public.loans
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- loan_reminder_log (4.6, F29): tracks queued/sent due reminders; push delivery lands with F20.
-- ---------------------------------------------------------------------------

create table public.loan_reminder_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  kind text not null check (kind in ('due_soon', 'due_today', 'overdue')),
  due_date date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (loan_id, kind, due_date)
);

create index loan_reminder_log_pending on public.loan_reminder_log (created_at)
  where sent_at is null;

alter table public.loan_reminder_log enable row level security;

create policy "loan_reminder_log: select own" on public.loan_reminder_log
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- transactions.loan_id and ledger rules (4.4)
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column loan_id uuid references public.loans (id);

create index transactions_user_loan on public.transactions (user_id, loan_id)
  where loan_id is not null;

-- Loan and repayment rows must carry loan_id and the right sign; other kinds have no loan_id.
create function public.check_loan_transaction()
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
  elsif new.loan_id is not null then
    raise exception 'This entry has no loan' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_loan_transaction() from public, anon, authenticated;

create trigger transactions_check_loan
  before insert or update on public.transactions
  for each row execute function public.check_loan_transaction();

-- Keep earlier rules and also block future-dated loan/repayment entries.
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
    'loan_out', 'loan_in', 'repay_in', 'repay_out'
  )
    and (tg_op = 'INSERT' or new.occurred_at is distinct from old.occurred_at)
    and new.occurred_at > now() + interval '5 minutes' then
    raise exception 'Date can''t be in the future' using errcode = '22023';
  end if;

  if new.kind not in ('expense', 'income', 'fee') then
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
      or v_category.kind <> (case when new.kind = 'income' then 'income' else 'expense' end) then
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
-- list_transactions: include loan_id so Activity rows can link to their loan.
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
  category_id uuid,
  occurred_at timestamptz,
  note text,
  source text,
  updated_at timestamptz,
  group_id uuid,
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
    t.rate_to_base::text, t.category_id, t.occurred_at, t.note, t.source, t.updated_at,
    t.group_id, t.loan_id, peer.account_id, peer.asset, peer.amount::text,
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
    where t.kind in ('transfer_out', 'transfer_in')
      and p.user_id = t.user_id
      and p.group_id = t.group_id
      and p.deleted_at is null
      and p.kind = case t.kind when 'transfer_out' then 'transfer_in' else 'transfer_out' end
    limit 1
  ) peer on true
  where t.user_id = (select auth.uid())
    and t.deleted_at is null
    and t.occurred_at >= p_start
    and t.occurred_at < p_end
    and (p_kinds is null or t.kind = any (p_kinds))
    and (p_category_ids is null or t.category_id = any (p_category_ids))
    and (p_account_ids is null or t.account_id = any (p_account_ids))
    and (t.kind <> 'transfer_in' or peer.account_id is null
      or (p_account_ids is not null and peer.account_id <> all (p_account_ids)))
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

-- ---------------------------------------------------------------------------
-- Contact RPCs (F27). Run as the caller (RLS applies).
-- ---------------------------------------------------------------------------

create function public.upsert_contact(
  p_id uuid,
  p_name text,
  p_phone text,
  p_source text,
  p_updated_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.contacts;
  v_name text := trim(coalesce(p_name, ''));
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_source text := coalesce(nullif(trim(p_source), ''), 'manual');
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_updated_at is null then
    raise exception 'Missing id or timestamp' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'Enter a contact name' using errcode = '22023';
  end if;
  if v_phone is not null and char_length(v_phone) > 32 then
    raise exception 'Phone number is too long' using errcode = '22023';
  end if;
  if v_source not in ('manual', 'phone') then
    raise exception 'Invalid contact source' using errcode = '22023';
  end if;

  select * into v_existing from public.contacts
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;
    update public.contacts set
      name = v_name,
      phone = v_phone,
      updated_at = p_updated_at
    where id = p_id;
  else
    insert into public.contacts (id, user_id, name, phone, source, created_at, updated_at)
    values (p_id, v_uid, v_name, v_phone, v_source, p_updated_at, p_updated_at);
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_contact(uuid, text, text, text, timestamptz) from public, anon;
grant execute on function public.upsert_contact(uuid, text, text, text, timestamptz) to authenticated;

-- Batch import of phone contacts (Android F27). Deduplicates against live contacts by normalized
-- phone digits (when present) or case-insensitive name. Returns count of newly inserted rows.
create function public.import_contacts(
  p_items jsonb,
  p_updated_at timestamptz
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_item jsonb;
  v_id uuid;
  v_name text;
  v_phone text;
  v_norm_phone text;
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or p_updated_at is null then
    raise exception 'Invalid import payload' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_name := trim(coalesce(v_item ->> 'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 80 then
      continue;
    end if;
    v_phone := nullif(trim(coalesce(v_item ->> 'phone', '')), '');
    if v_phone is not null and char_length(v_phone) > 32 then
      v_phone := left(v_phone, 32);
    end if;
    v_norm_phone := nullif(regexp_replace(coalesce(v_phone, ''), '[^0-9+]', '', 'g'), '');
    v_id := coalesce(nullif(v_item ->> 'id', '')::uuid, gen_random_uuid());

    if exists (
      select 1 from public.contacts c
      where c.user_id = v_uid
        and c.deleted_at is null
        and (
          (v_norm_phone is not null and regexp_replace(coalesce(c.phone, ''), '[^0-9+]', '', 'g') = v_norm_phone)
          or (v_norm_phone is null and lower(c.name) = lower(v_name))
        )
    ) then
      continue;
    end if;

    insert into public.contacts (id, user_id, name, phone, source, created_at, updated_at)
    values (v_id, v_uid, v_name, v_phone, 'phone', p_updated_at, p_updated_at)
    on conflict (id) do nothing;

    if found then
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke execute on function public.import_contacts(jsonb, timestamptz) from public, anon;
grant execute on function public.import_contacts(jsonb, timestamptz) to authenticated;

-- Soft-deletes a contact. Blocked while any live loan for this contact still has an open balance.
create function public.delete_contact(p_id uuid, p_updated_at timestamptz)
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
        select sum(abs(t.amount))
        from public.transactions t
        where t.user_id = v_uid
          and t.loan_id = l.id
          and t.kind in ('repay_in', 'repay_out')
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

revoke execute on function public.delete_contact(uuid, timestamptz) from public, anon;
grant execute on function public.delete_contact(uuid, timestamptz) to authenticated;

create function public.restore_contact(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_contact public.contacts;
begin
  select * into v_contact from public.contacts
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_contact.deleted_at is null or v_contact.updated_at >= p_updated_at then
    return false;
  end if;

  update public.contacts
  set deleted_at = null, updated_at = p_updated_at
  where id = p_id;
  return true;
end;
$$;

revoke execute on function public.restore_contact(uuid, timestamptz) from public, anon;
grant execute on function public.restore_contact(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Loan & repayment RPCs (F28, F29). Run as the caller (RLS applies).
-- ---------------------------------------------------------------------------

-- Inserts or updates a loan and its principal ledger row atomically. Everything can be edited:
-- flipping direction also flips existing repayments' kind & sign; changing currency is blocked
-- only while live repayments exist in the old currency.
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
  p_source text default 'manual'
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
  v_principal bigint;
  v_rate numeric;
  v_signed bigint;
  v_tx_kind text;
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

    update public.transactions set
      account_id = v_account.id,
      asset = v_account.asset,
      kind = v_tx_kind,
      amount = v_signed,
      base_amount = public.to_base_at(v_signed, v_account.asset, v_rate),
      rate_to_base = v_rate,
      occurred_at = p_opened_at,
      note = v_note,
      updated_at = p_updated_at
    where loan_id = p_id and user_id = v_uid
      and kind in ('loan_out', 'loan_in') and deleted_at is null;

    if p_direction <> v_loan.direction then
      update public.transactions set
        kind = case when p_direction = 'lent' then 'repay_in' else 'repay_out' end,
        amount = -amount,
        base_amount = -base_amount,
        updated_at = p_updated_at
      where loan_id = p_id and user_id = v_uid
        and kind in ('repay_in', 'repay_out') and deleted_at is null;
    end if;
  else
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
      occurred_at, note, loan_id, source, created_at, updated_at
    )
    values (
      p_tx_id, v_uid, v_account.id, v_account.asset, v_tx_kind, v_signed,
      public.to_base_at(v_signed, v_account.asset, v_rate), v_rate,
      p_opened_at, v_note, p_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text
) from public, anon;
grant execute on function public.upsert_loan(
  uuid, uuid, uuid, text, uuid, text, timestamptz, timestamptz, text, timestamptz, text, text
) to authenticated;

-- Soft-deletes a loan and all its live ledger rows (principal + repayments) with one `deleted_at`,
-- so restore_loan brings back the exact same set.
create function public.delete_loan(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_loan public.loans;
begin
  select * into v_loan from public.loans
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_loan.deleted_at is not null or v_loan.updated_at >= p_updated_at then
    return false;
  end if;

  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where loan_id = p_id and user_id = v_uid and deleted_at is null;

  update public.loans
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where id = p_id;
  return true;
end;
$$;

revoke execute on function public.delete_loan(uuid, timestamptz) from public, anon;
grant execute on function public.delete_loan(uuid, timestamptz) to authenticated;

create function public.restore_loan(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_loan public.loans;
begin
  select * into v_loan from public.loans
  where id = p_id and user_id = v_uid
  for update;

  if not found or v_loan.deleted_at is null or v_loan.updated_at >= p_updated_at then
    return false;
  end if;

  update public.loans
  set deleted_at = null, updated_at = p_updated_at
  where id = p_id;

  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where loan_id = p_id and user_id = v_uid and deleted_at = v_loan.deleted_at;
  return true;
end;
$$;

revoke execute on function public.restore_loan(uuid, timestamptz) from public, anon;
grant execute on function public.restore_loan(uuid, timestamptz) to authenticated;

-- Inserts or updates one repayment row against a live loan. Account asset must match loan.asset.
-- Overpayment is allowed (system-design 4.6).
create function public.upsert_repayment(
  p_id uuid,
  p_loan_id uuid,
  p_account_id uuid,
  p_amount text,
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
  v_existing public.transactions;
  v_amount bigint;
  v_rate numeric;
  v_kind text;
  v_signed bigint;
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

  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);
  v_kind := case when v_loan.direction = 'lent' then 'repay_in' else 'repay_out' end;
  v_signed := case when v_loan.direction = 'lent' then v_amount else -v_amount end;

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
    update public.transactions set
      account_id = v_account.id,
      asset = v_account.asset,
      kind = v_kind,
      amount = v_signed,
      base_amount = public.to_base_at(v_signed, v_account.asset, v_rate),
      rate_to_base = v_rate,
      occurred_at = p_occurred_at,
      note = v_note,
      updated_at = p_updated_at
    where id = p_id;
  else
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, loan_id, source, created_at, updated_at
    )
    values (
      p_id, v_uid, v_account.id, v_account.asset, v_kind, v_signed,
      public.to_base_at(v_signed, v_account.asset, v_rate), v_rate,
      p_occurred_at, v_note, p_loan_id, coalesce(p_source, 'manual'), p_updated_at, p_updated_at
    );
  end if;
  return true;
end;
$$;

revoke execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text
) from public, anon;
grant execute on function public.upsert_repayment(
  uuid, uuid, uuid, text, timestamptz, text, timestamptz, text, text
) to authenticated;

create function public.delete_repayment(p_id uuid, p_updated_at timestamptz)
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

  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where id = p_id;
  return true;
end;
$$;

revoke execute on function public.delete_repayment(uuid, timestamptz) from public, anon;
grant execute on function public.delete_repayment(uuid, timestamptz) to authenticated;

create function public.restore_repayment(p_id uuid, p_updated_at timestamptz)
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

  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where id = p_id;
  return true;
end;
$$;

revoke execute on function public.restore_repayment(uuid, timestamptz) from public, anon;
grant execute on function public.restore_repayment(uuid, timestamptz) to authenticated;

