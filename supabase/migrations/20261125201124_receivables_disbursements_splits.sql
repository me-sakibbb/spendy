-- Receivables, Disbursements & Split Costs (F53, F54, F55).
-- Follows docs/system-design.md sections 4.4, 4.6, 5, 7 and 11.

-- ---------------------------------------------------------------------------
-- 1. Tables: receivables, disbursement_items, receivable_reminder_log, split_expenses
-- ---------------------------------------------------------------------------

create table public.receivables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid references public.contacts (id),
  payer_name text check (payer_name is null or char_length(trim(payer_name)) between 1 and 80),
  title text not null check (char_length(trim(title)) between 1 and 160),
  category_id uuid not null references public.categories (id),
  asset text not null references public.assets (code),
  expected_amount bigint not null check (expected_amount > 0),
  expected_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  is_direct_income boolean not null default false,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index receivables_user_active on public.receivables (user_id, created_at desc)
  where deleted_at is null;
create index receivables_user_due on public.receivables (user_id, expected_at)
  where deleted_at is null and expected_at is not null and settled_at is null;
create index receivables_user_seq on public.receivables (user_id, server_seq);

create trigger receivables_server_seq
  before insert or update on public.receivables
  for each row execute function public.set_server_seq();

alter table public.receivables enable row level security;

create policy "receivables: select own" on public.receivables
  for select to authenticated using (user_id = (select auth.uid()));
create policy "receivables: insert own" on public.receivables
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "receivables: update own" on public.receivables
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "receivables: delete own" on public.receivables
  for delete to authenticated using (user_id = (select auth.uid()));

create table public.disbursement_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  receivable_id uuid not null references public.receivables (id) on delete cascade,
  contact_id uuid references public.contacts (id),
  recipient_name text not null check (char_length(trim(recipient_name)) between 1 and 80),
  planned_amount bigint not null check (planned_amount > 0),
  due_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index disbursement_items_receivable on public.disbursement_items (user_id, receivable_id, sort_order)
  where deleted_at is null;
create index disbursement_items_user_due on public.disbursement_items (user_id, due_at)
  where deleted_at is null and due_at is not null;
create index disbursement_items_user_seq on public.disbursement_items (user_id, server_seq);

create trigger disbursement_items_server_seq
  before insert or update on public.disbursement_items
  for each row execute function public.set_server_seq();

alter table public.disbursement_items enable row level security;

create policy "disbursement_items: select own" on public.disbursement_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "disbursement_items: insert own" on public.disbursement_items
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "disbursement_items: update own" on public.disbursement_items
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "disbursement_items: delete own" on public.disbursement_items
  for delete to authenticated using (user_id = (select auth.uid()));

create table public.receivable_reminder_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  receivable_id uuid not null references public.receivables (id) on delete cascade,
  kind text not null check (kind in ('due_soon', 'due_today', 'overdue', 'disburse_due')),
  due_date date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (receivable_id, kind, due_date)
);

create index receivable_reminder_log_pending on public.receivable_reminder_log (created_at)
  where sent_at is null;

alter table public.receivable_reminder_log enable row level security;

create policy "receivable_reminder_log: select own" on public.receivable_reminder_log
  for select to authenticated using (user_id = (select auth.uid()));

create table public.split_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  group_id uuid not null unique,
  account_id uuid not null references public.accounts (id),
  asset text not null references public.assets (code),
  total_amount bigint not null check (total_amount > 0),
  my_share bigint not null check (my_share >= 0),
  category_id uuid not null references public.categories (id),
  occurred_at timestamptz not null default now(),
  due_at timestamptz,
  note text not null check (char_length(trim(note)) between 1 and 500),
  split_mode text not null check (split_mode in ('equal', 'custom')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_seq bigint not null
);

create index split_expenses_user_occurred on public.split_expenses (user_id, occurred_at desc)
  where deleted_at is null;
create index split_expenses_user_seq on public.split_expenses (user_id, server_seq);

create trigger split_expenses_server_seq
  before insert or update on public.split_expenses
  for each row execute function public.set_server_seq();

alter table public.split_expenses enable row level security;

create policy "split_expenses: select own" on public.split_expenses
  for select to authenticated using (user_id = (select auth.uid()));
create policy "split_expenses: insert own" on public.split_expenses
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "split_expenses: update own" on public.split_expenses
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "split_expenses: delete own" on public.split_expenses
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Extend loans & transactions
-- ---------------------------------------------------------------------------

alter table public.loans
  add column split_expense_id uuid references public.split_expenses (id);

create index loans_user_split on public.loans (user_id, split_expense_id)
  where split_expense_id is not null and deleted_at is null;

alter table public.transactions
  drop constraint if exists transactions_kind_check;

alter table public.transactions
  add constraint transactions_kind_check check (kind in (
    'expense', 'income', 'fee', 'transfer_out', 'transfer_in', 'adjustment',
    'loan_out', 'loan_in', 'repay_in', 'repay_out', 'trade_out', 'trade_in',
    'disburse_hold', 'disburse_out', 'interest_income', 'interest_expense'
  ));

alter table public.transactions
  add column receivable_id uuid references public.receivables (id),
  add column disbursement_item_id uuid references public.disbursement_items (id),
  add column split_expense_id uuid references public.split_expenses (id);

create index transactions_user_receivable on public.transactions (user_id, receivable_id)
  where receivable_id is not null and deleted_at is null;
create index transactions_user_split on public.transactions (user_id, split_expense_id)
  where split_expense_id is not null and deleted_at is null;

create function public.check_receivable_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind in ('disburse_hold', 'disburse_out') then
    if new.receivable_id is null then
      raise exception 'Disbursement entry needs a receivable' using errcode = '22023';
    end if;
    if new.kind = 'disburse_out' and new.amount >= 0 then
      raise exception 'Invalid amount sign' using errcode = '22023';
    end if;
    if new.kind = 'disburse_hold' and new.amount = 0 then
      raise exception 'Invalid amount sign' using errcode = '22023';
    end if;
  elsif new.receivable_id is not null then
    if new.kind = 'income' and new.amount <= 0 then
      raise exception 'Invalid amount sign' using errcode = '22023';
    elsif new.kind = 'fee' then
      if new.group_id is null or new.amount >= 0 then
        raise exception 'Invalid receivable fee' using errcode = '22023';
      end if;
    elsif new.kind not in ('income', 'fee') then
      raise exception 'This entry cannot link to a receivable' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.check_receivable_transaction() from public, anon, authenticated;

create trigger transactions_check_receivable
  before insert or update on public.transactions
  for each row execute function public.check_receivable_transaction();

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
    'disburse_hold', 'disburse_out'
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
-- 3. Receivable & Disbursement RPCs
-- ---------------------------------------------------------------------------

create function public.upsert_receivable(
  p_id uuid,
  p_title text,
  p_contact_id uuid,
  p_payer_name text,
  p_category_id uuid,
  p_asset text,
  p_expected_amount text,
  p_expected_at timestamptz,
  p_note text,
  p_items jsonb,
  p_updated_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.receivables;
  v_category public.categories;
  v_expected bigint;
  v_asset text := upper(trim(coalesce(p_asset, 'BDT')));
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_payer text := nullif(trim(coalesce(p_payer_name, '')), '');
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_item jsonb;
  v_item_id uuid;
  v_item_amt bigint;
  v_item_name text;
  v_item_contact uuid;
  v_keep_ids uuid[] := '{}';
  v_idx integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_id is null or p_updated_at is null then
    raise exception 'Missing id or timestamp' using errcode = '22023';
  end if;
  if v_title is null then
    raise exception 'Add a title' using errcode = '22023';
  end if;
  if v_asset not in ('BDT', 'USD') then
    raise exception 'Receivables support BDT and USD only' using errcode = '22023';
  end if;
  if p_expected_amount is null or p_expected_amount !~ '^\d{1,18}$' or p_expected_amount::bigint <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_expected := p_expected_amount::bigint;

  select * into v_category from public.categories
  where id = p_category_id and user_id = v_uid and deleted_at is null and kind = 'income';
  if not found then
    raise exception 'Pick an income category' using errcode = '22023';
  end if;

  if p_contact_id is not null then
    perform 1 from public.contacts
    where id = p_contact_id and user_id = v_uid and deleted_at is null;
    if not found then
      raise exception 'Unknown contact' using errcode = '22023';
    end if;
  end if;

  select * into v_existing from public.receivables
  where id = p_id and user_id = v_uid
  for update;

  if found then
    if v_existing.updated_at >= p_updated_at or v_existing.deleted_at is not null then
      return false;
    end if;
    update public.receivables set
      title = v_title,
      contact_id = p_contact_id,
      payer_name = v_payer,
      category_id = v_category.id,
      asset = v_asset,
      expected_amount = v_expected,
      expected_at = p_expected_at,
      note = v_note,
      updated_at = p_updated_at
    where id = p_id;
  else
    insert into public.receivables (
      id, user_id, contact_id, payer_name, title, category_id, asset,
      expected_amount, expected_at, note, created_at, updated_at
    ) values (
      p_id, v_uid, p_contact_id, v_payer, v_title, v_category.id, v_asset,
      v_expected, p_expected_at, v_note, p_updated_at, p_updated_at
    );
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select * from jsonb_array_elements(p_items) loop
      v_item_id := (v_item ->> 'id')::uuid;
      v_item_name := nullif(trim(coalesce(v_item ->> 'recipient_name', '')), '');
      v_item_contact := nullif(v_item ->> 'contact_id', '')::uuid;
      if (v_item ->> 'planned_amount') is null or (v_item ->> 'planned_amount') !~ '^\d{1,18}$' then
        raise exception 'Invalid disbursement amount' using errcode = '22023';
      end if;
      v_item_amt := (v_item ->> 'planned_amount')::bigint;
      if v_item_amt <= 0 or v_item_name is null then
        raise exception 'Each disbursement needs a name and amount' using errcode = '22023';
      end if;

      v_keep_ids := array_append(v_keep_ids, v_item_id);

      insert into public.disbursement_items (
        id, user_id, receivable_id, contact_id, recipient_name, planned_amount,
        due_at, note, sort_order, created_at, updated_at
      ) values (
        v_item_id, v_uid, p_id, v_item_contact, v_item_name, v_item_amt,
        nullif(v_item ->> 'due_at', '')::timestamptz,
        nullif(trim(coalesce(v_item ->> 'note', '')), ''),
        v_idx, p_updated_at, p_updated_at
      )
      on conflict (id) do update set
        contact_id = excluded.contact_id,
        recipient_name = excluded.recipient_name,
        planned_amount = excluded.planned_amount,
        due_at = excluded.due_at,
        note = excluded.note,
        sort_order = excluded.sort_order,
        deleted_at = null,
        updated_at = p_updated_at
      where public.disbursement_items.user_id = v_uid;

      v_idx := v_idx + 1;
    end loop;
  end if;

  update public.disbursement_items
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where receivable_id = p_id
    and user_id = v_uid
    and deleted_at is null
    and not (id = any (v_keep_ids));

  return true;
end;
$$;

revoke execute on function public.upsert_receivable(
  uuid, text, uuid, text, uuid, text, text, timestamptz, text, jsonb, timestamptz
) from public, anon;
grant execute on function public.upsert_receivable(
  uuid, text, uuid, text, uuid, text, text, timestamptz, text, jsonb, timestamptz
) to authenticated;

create function public.delete_receivable(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.receivables;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_row from public.receivables where id = p_id and user_id = v_uid for update;
  if not found or v_row.deleted_at is not null or v_row.updated_at >= p_updated_at then
    return false;
  end if;

  update public.receivables set deleted_at = p_updated_at, updated_at = p_updated_at where id = p_id;
  update public.disbursement_items
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where receivable_id = p_id and user_id = v_uid and deleted_at is null;
  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where receivable_id = p_id and user_id = v_uid and deleted_at is null;

  return true;
end;
$$;

revoke execute on function public.delete_receivable(uuid, timestamptz) from public, anon;
grant execute on function public.delete_receivable(uuid, timestamptz) to authenticated;

create function public.restore_receivable(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.receivables;
  v_del timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_row from public.receivables where id = p_id and user_id = v_uid for update;
  if not found or v_row.deleted_at is null or v_row.updated_at >= p_updated_at then
    return false;
  end if;

  v_del := v_row.deleted_at;
  update public.receivables set deleted_at = null, updated_at = p_updated_at where id = p_id;
  update public.disbursement_items
  set deleted_at = null, updated_at = p_updated_at
  where receivable_id = p_id and user_id = v_uid and deleted_at = v_del;
  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where receivable_id = p_id and user_id = v_uid and deleted_at = v_del;

  return true;
end;
$$;

revoke execute on function public.restore_receivable(uuid, timestamptz) from public, anon;
grant execute on function public.restore_receivable(uuid, timestamptz) to authenticated;

create function public.record_receivable_receipt(
  p_receivable_id uuid,
  p_group_id uuid,
  p_income_tx_id uuid,
  p_hold_tx_id uuid,
  p_account_id uuid,
  p_income_amount text,
  p_hold_amount text,
  p_occurred_at timestamptz,
  p_note text,
  p_rate_to_base text default null,
  p_updated_at timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rec public.receivables;
  v_account public.accounts;
  v_inc bigint := 0;
  v_hold bigint := 0;
  v_rate numeric;
  v_note text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_income_amount is not null and p_income_amount <> '' then
    if p_income_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid income amount' using errcode = '22023';
    end if;
    v_inc := p_income_amount::bigint;
  end if;
  if p_hold_amount is not null and p_hold_amount <> '' then
    if p_hold_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid disbursement hold amount' using errcode = '22023';
    end if;
    v_hold := p_hold_amount::bigint;
  end if;
  if v_inc + v_hold <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;

  select * into v_rec from public.receivables
  where id = p_receivable_id and user_id = v_uid and deleted_at is null
  for update;
  if not found then
    raise exception 'Unknown receivable' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset <> v_rec.asset then
    raise exception 'Pick an account in %', v_rec.asset using errcode = '22023';
  end if;

  v_rate := public.resolve_rate_to_base(v_rec.asset, p_rate_to_base);
  v_note := coalesce(nullif(trim(coalesce(p_note, '')), ''), v_rec.title);

  if v_inc > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, receivable_id, source, created_at, updated_at
    ) values (
      p_income_tx_id, v_uid, v_account.id, v_rec.asset, 'income',
      v_inc, public.to_base_at(v_inc, v_rec.asset, v_rate), v_rate,
      v_rec.category_id, p_occurred_at, v_note, p_group_id, v_rec.id, 'manual',
      p_updated_at, p_updated_at
    );
  end if;

  if v_hold > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, receivable_id, source, created_at, updated_at
    ) values (
      p_hold_tx_id, v_uid, v_account.id, v_rec.asset, 'disburse_hold',
      v_hold, public.to_base_at(v_hold, v_rec.asset, v_rate), v_rate,
      p_occurred_at, v_note, p_group_id, v_rec.id, 'manual',
      p_updated_at, p_updated_at
    );
  end if;

  update public.receivables
  set settled_at = null, updated_at = p_updated_at
  where id = v_rec.id;

  return true;
end;
$$;

revoke execute on function public.record_receivable_receipt(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, text, text, timestamptz
) from public, anon;
grant execute on function public.record_receivable_receipt(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, text, text, timestamptz
) to authenticated;

create function public.delete_receivable_receipt(p_group_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where group_id = p_group_id
    and user_id = v_uid
    and receivable_id is not null
    and kind in ('income', 'disburse_hold')
    and deleted_at is null;
  return found;
end;
$$;

revoke execute on function public.delete_receivable_receipt(uuid, timestamptz) from public, anon;
grant execute on function public.delete_receivable_receipt(uuid, timestamptz) to authenticated;

create function public.restore_receivable_receipt(p_group_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_del timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select max(deleted_at) into v_del
  from public.transactions
  where group_id = p_group_id and user_id = v_uid and receivable_id is not null
    and kind in ('income', 'disburse_hold') and deleted_at is not null;
  if v_del is null then
    return false;
  end if;
  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where group_id = p_group_id and user_id = v_uid and receivable_id is not null
    and kind in ('income', 'disburse_hold') and deleted_at = v_del;
  return found;
end;
$$;

revoke execute on function public.restore_receivable_receipt(uuid, timestamptz) from public, anon;
grant execute on function public.restore_receivable_receipt(uuid, timestamptz) to authenticated;

create function public.record_disbursement(
  p_id uuid,
  p_receivable_id uuid,
  p_disbursement_item_id uuid,
  p_account_id uuid,
  p_amount text,
  p_fee_amount text default '0',
  p_fee_id uuid default null,
  p_occurred_at timestamptz default now(),
  p_note text default null,
  p_rate_to_base text default null,
  p_updated_at timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rec public.receivables;
  v_account public.accounts;
  v_item public.disbursement_items;
  v_amount bigint;
  v_fee bigint := 0;
  v_rate numeric;
  v_fee_category uuid;
  v_group_id uuid;
  v_note text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_amount is null or p_amount !~ '^\d{1,18}$' or p_amount::bigint <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_amount := p_amount::bigint;

  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;

  select * into v_rec from public.receivables
  where id = p_receivable_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown receivable' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset <> v_rec.asset then
    raise exception 'Pick an account in %', v_rec.asset using errcode = '22023';
  end if;

  if p_disbursement_item_id is not null then
    select * into v_item from public.disbursement_items
    where id = p_disbursement_item_id and receivable_id = v_rec.id and user_id = v_uid and deleted_at is null;
    if not found then
      raise exception 'Unknown disbursement recipient' using errcode = '22023';
    end if;
  end if;

  if v_fee > 0 then
    if v_account.type = 'cash' then
      raise exception 'Cash accounts can''t have a transaction fee' using errcode = '22023';
    end if;
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'The Fees & Charges category is missing' using errcode = '55000';
    end if;
    v_group_id := p_id;
  end if;

  v_rate := public.resolve_rate_to_base(v_rec.asset, p_rate_to_base);
  v_note := coalesce(
    nullif(trim(coalesce(p_note, '')), ''),
    case when v_item.id is not null then 'Disbursed to ' || v_item.recipient_name else v_rec.title end
  );

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
    occurred_at, note, group_id, receivable_id, disbursement_item_id, source, created_at, updated_at
  ) values (
    p_id, v_uid, v_account.id, v_rec.asset, 'disburse_out',
    -v_amount, public.to_base_at(-v_amount, v_rec.asset, v_rate), v_rate,
    p_occurred_at, v_note, v_group_id, v_rec.id, p_disbursement_item_id, 'manual',
    p_updated_at, p_updated_at
  );

  if v_fee > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, receivable_id, disbursement_item_id, source, created_at, updated_at
    ) values (
      coalesce(p_fee_id, gen_random_uuid()), v_uid, v_account.id, v_rec.asset, 'fee',
      -v_fee, public.to_base_at(-v_fee, v_rec.asset, v_rate), v_rate,
      v_fee_category, p_occurred_at, 'Disbursement fee', v_group_id, v_rec.id, p_disbursement_item_id,
      'manual', p_updated_at, p_updated_at
    );
  end if;

  update public.receivables
  set settled_at = null, updated_at = p_updated_at
  where id = v_rec.id;

  return true;
end;
$$;

revoke execute on function public.record_disbursement(
  uuid, uuid, uuid, uuid, text, text, uuid, timestamptz, text, text, timestamptz
) from public, anon;
grant execute on function public.record_disbursement(
  uuid, uuid, uuid, uuid, text, text, uuid, timestamptz, text, text, timestamptz
) to authenticated;

create function public.delete_disbursement(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_tx from public.transactions
  where id = p_id and user_id = v_uid and kind = 'disburse_out' and deleted_at is null
  for update;
  if not found then
    return false;
  end if;

  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where user_id = v_uid and deleted_at is null
    and (id = p_id or (v_tx.group_id is not null and group_id = v_tx.group_id and kind = 'fee'));

  return true;
end;
$$;

revoke execute on function public.delete_disbursement(uuid, timestamptz) from public, anon;
grant execute on function public.delete_disbursement(uuid, timestamptz) to authenticated;

create function public.restore_disbursement(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_tx from public.transactions
  where id = p_id and user_id = v_uid and kind = 'disburse_out' and deleted_at is not null
  for update;
  if not found then
    return false;
  end if;

  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where user_id = v_uid and deleted_at = v_tx.deleted_at
    and (id = p_id or (v_tx.group_id is not null and group_id = v_tx.group_id and kind = 'fee'));

  return true;
end;
$$;

revoke execute on function public.restore_disbursement(uuid, timestamptz) from public, anon;
grant execute on function public.restore_disbursement(uuid, timestamptz) to authenticated;

create function public.settle_receivable_variance(
  p_receivable_id uuid,
  p_account_id uuid,
  p_occurred_at timestamptz default now(),
  p_updated_at timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rec public.receivables;
  v_account public.accounts;
  v_held bigint;
  v_disbursed bigint;
  v_delta bigint;
  v_rate numeric;
  v_group_id uuid := gen_random_uuid();
  v_other_cat uuid;
  v_inc_tx public.transactions;
  v_reduce bigint;
  v_remaining_neg bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_rec from public.receivables
  where id = p_receivable_id and user_id = v_uid and deleted_at is null
  for update;
  if not found then
    raise exception 'Unknown receivable' using errcode = '22023';
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  select
    coalesce(sum(case when kind = 'disburse_hold' then amount else 0 end), 0),
    coalesce(sum(case when kind = 'disburse_out' then -amount else 0 end), 0)
  into v_held, v_disbursed
  from public.transactions
  where receivable_id = p_receivable_id and user_id = v_uid and deleted_at is null;

  v_delta := v_held - v_disbursed;
  v_rate := public.resolve_rate_to_base(v_rec.asset, null);

  if v_delta > 0 then
    -- Saved disbursement funds become net income; zero net cash change on account.
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, receivable_id, source, created_at, updated_at
    ) values (
      gen_random_uuid(), v_uid, v_account.id, v_rec.asset, 'disburse_hold',
      -v_delta, public.to_base_at(-v_delta, v_rec.asset, v_rate), v_rate,
      p_occurred_at, 'Unspent disbursement settled: ' || v_rec.title, v_group_id, v_rec.id, 'manual',
      p_updated_at, p_updated_at
    );
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, receivable_id, source, created_at, updated_at
    ) values (
      gen_random_uuid(), v_uid, v_account.id, v_rec.asset, 'income',
      v_delta, public.to_base_at(v_delta, v_rec.asset, v_rate), v_rate,
      v_rec.category_id, p_occurred_at, 'Settled surplus: ' || v_rec.title, v_group_id, v_rec.id, 'manual',
      p_updated_at, p_updated_at
    );
  elsif v_delta < 0 then
    -- Over-disbursed: reduce existing receipt income legs first; any excess becomes an expense.
    v_remaining_neg := -v_delta;
    for v_inc_tx in
      select * from public.transactions
      where receivable_id = p_receivable_id and user_id = v_uid and kind = 'income' and deleted_at is null and amount > 0
      order by occurred_at desc, created_at desc
    loop
      exit when v_remaining_neg <= 0;
      v_reduce := least(v_inc_tx.amount, v_remaining_neg);
      if v_reduce = v_inc_tx.amount then
        update public.transactions set
          kind = 'disburse_hold',
          category_id = null,
          updated_at = p_updated_at
        where id = v_inc_tx.id;
      else
        update public.transactions set
          amount = v_inc_tx.amount - v_reduce,
          base_amount = public.to_base_at(v_inc_tx.amount - v_reduce, v_inc_tx.asset, v_inc_tx.rate_to_base),
          updated_at = p_updated_at
        where id = v_inc_tx.id;
        insert into public.transactions (
          id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
          occurred_at, note, group_id, receivable_id, source, created_at, updated_at
        ) values (
          gen_random_uuid(), v_uid, v_inc_tx.account_id, v_inc_tx.asset, 'disburse_hold',
          v_reduce, public.to_base_at(v_reduce, v_inc_tx.asset, v_inc_tx.rate_to_base), v_inc_tx.rate_to_base,
          v_inc_tx.occurred_at, 'Over-disbursed adjustment: ' || v_rec.title, v_inc_tx.group_id, v_rec.id, 'manual',
          p_updated_at, p_updated_at
        );
      end if;
      v_remaining_neg := v_remaining_neg - v_reduce;
    end loop;

    if v_remaining_neg > 0 then
      select id into v_other_cat from public.categories
      where user_id = v_uid and system_key = 'other' and deleted_at is null;
      if not found then
        raise exception 'Other expense category missing' using errcode = '55000';
      end if;
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
        occurred_at, note, group_id, receivable_id, source, created_at, updated_at
      ) values (
        gen_random_uuid(), v_uid, v_account.id, v_rec.asset, 'disburse_hold',
        v_remaining_neg, public.to_base_at(v_remaining_neg, v_rec.asset, v_rate), v_rate,
        p_occurred_at, 'Over-disbursed variance: ' || v_rec.title, v_group_id, v_rec.id, 'manual',
        p_updated_at, p_updated_at
      );
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
        category_id, occurred_at, note, group_id, source, created_at, updated_at
      ) values (
        gen_random_uuid(), v_uid, v_account.id, v_rec.asset, 'expense',
        -v_remaining_neg, public.to_base_at(-v_remaining_neg, v_rec.asset, v_rate), v_rate,
        v_other_cat, p_occurred_at, 'Over-disbursed: ' || v_rec.title, v_group_id, 'manual',
        p_updated_at, p_updated_at
      );
    end if;
  end if;

  update public.receivables
  set settled_at = p_updated_at, updated_at = p_updated_at
  where id = v_rec.id;

  return true;
end;
$$;

revoke execute on function public.settle_receivable_variance(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.settle_receivable_variance(uuid, uuid, timestamptz, timestamptz) to authenticated;

create function public.create_direct_income_with_disbursement(
  p_receivable_id uuid,
  p_group_id uuid,
  p_income_tx_id uuid,
  p_hold_tx_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_total_amount text,
  p_occurred_at timestamptz,
  p_note text,
  p_tags text[],
  p_rate_to_base text default null,
  p_pay_now boolean default false,
  p_pay_account_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_updated_at timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_pay_account public.accounts;
  v_category public.categories;
  v_total bigint;
  v_disburse_total bigint := 0;
  v_net_income bigint;
  v_rate numeric;
  v_pay_rate numeric;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_item jsonb;
  v_item_id uuid;
  v_item_amt bigint;
  v_item_name text;
  v_item_contact uuid;
  v_idx integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_note is null then
    raise exception 'Add a note' using errcode = '22023';
  end if;
  if p_total_amount is null or p_total_amount !~ '^\d{1,18}$' or p_total_amount::bigint <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_total := p_total_amount::bigint;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset not in ('BDT', 'USD') then
    raise exception 'Direct disbursements support BDT and USD accounts only' using errcode = '22023';
  end if;

  select * into v_category from public.categories
  where id = p_category_id and user_id = v_uid and deleted_at is null and kind = 'income';
  if not found then
    raise exception 'Pick an income category' using errcode = '22023';
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select * from jsonb_array_elements(p_items) loop
      if (v_item ->> 'planned_amount') is null or (v_item ->> 'planned_amount') !~ '^\d{1,18}$' then
        raise exception 'Invalid disbursement amount' using errcode = '22023';
      end if;
      v_item_amt := (v_item ->> 'planned_amount')::bigint;
      if v_item_amt <= 0 then
        raise exception 'Disbursement amounts must be positive' using errcode = '22023';
      end if;
      v_disburse_total := v_disburse_total + v_item_amt;
    end loop;
  end if;

  if v_disburse_total <= 0 or v_disburse_total > v_total then
    raise exception 'Disbursement total must be between 0 and total amount' using errcode = '22023';
  end if;

  v_net_income := v_total - v_disburse_total;
  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);

  insert into public.receivables (
    id, user_id, title, category_id, asset, expected_amount, expected_at,
    note, is_direct_income, settled_at, created_at, updated_at
  ) values (
    p_receivable_id, v_uid, left(v_note, 160), v_category.id, v_account.asset, v_total,
    p_occurred_at, v_note, true, case when p_pay_now then p_updated_at else null end,
    p_updated_at, p_updated_at
  );

  if v_net_income > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, receivable_id, source, created_at, updated_at
    ) values (
      p_income_tx_id, v_uid, v_account.id, v_account.asset, 'income',
      v_net_income, public.to_base_at(v_net_income, v_account.asset, v_rate), v_rate,
      v_category.id, p_occurred_at, v_note, p_group_id, p_receivable_id, 'manual',
      p_updated_at, p_updated_at
    );
    if p_tags is not null and array_length(p_tags, 1) > 0 then
      perform public.set_transaction_tags(p_income_tx_id, p_tags, p_updated_at);
    end if;
  end if;

  insert into public.transactions (
    id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
    occurred_at, note, group_id, receivable_id, source, created_at, updated_at
  ) values (
    p_hold_tx_id, v_uid, v_account.id, v_account.asset, 'disburse_hold',
    v_disburse_total, public.to_base_at(v_disburse_total, v_account.asset, v_rate), v_rate,
    p_occurred_at, v_note, p_group_id, p_receivable_id, 'manual',
    p_updated_at, p_updated_at
  );

  if p_pay_now then
    select * into v_pay_account from public.accounts
    where id = coalesce(p_pay_account_id, p_account_id) and user_id = v_uid and deleted_at is null;
    if not found or v_pay_account.asset <> v_account.asset then
      raise exception 'Pick a payout account in %', v_account.asset using errcode = '22023';
    end if;
    v_pay_rate := public.resolve_rate_to_base(v_pay_account.asset, p_rate_to_base);
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_item ->> 'id')::uuid;
    v_item_name := nullif(trim(coalesce(v_item ->> 'recipient_name', '')), '');
    v_item_contact := nullif(v_item ->> 'contact_id', '')::uuid;
    v_item_amt := (v_item ->> 'planned_amount')::bigint;

    insert into public.disbursement_items (
      id, user_id, receivable_id, contact_id, recipient_name, planned_amount,
      due_at, note, sort_order, created_at, updated_at
    ) values (
      v_item_id, v_uid, p_receivable_id, v_item_contact, coalesce(v_item_name, 'Disbursement'), v_item_amt,
      nullif(v_item ->> 'due_at', '')::timestamptz,
      nullif(trim(coalesce(v_item ->> 'note', '')), ''),
      v_idx, p_updated_at, p_updated_at
    );

    if p_pay_now then
      insert into public.transactions (
        id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
        occurred_at, note, receivable_id, disbursement_item_id, source, created_at, updated_at
      ) values (
        gen_random_uuid(), v_uid, v_pay_account.id, v_pay_account.asset, 'disburse_out',
        -v_item_amt, public.to_base_at(-v_item_amt, v_pay_account.asset, v_pay_rate), v_pay_rate,
        p_occurred_at, 'Disbursed to ' || coalesce(v_item_name, 'Disbursement'),
        p_receivable_id, v_item_id, 'manual', p_updated_at, p_updated_at
      );
    end if;

    v_idx := v_idx + 1;
  end loop;

  return true;
end;
$$;

revoke execute on function public.create_direct_income_with_disbursement(
  uuid, uuid, uuid, uuid, uuid, uuid, text, timestamptz, text, text[], text, boolean, uuid, jsonb, timestamptz
) from public, anon;
grant execute on function public.create_direct_income_with_disbursement(
  uuid, uuid, uuid, uuid, uuid, uuid, text, timestamptz, text, text[], text, boolean, uuid, jsonb, timestamptz
) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Split Expenses RPCs (F55)
-- ---------------------------------------------------------------------------

create function public.upsert_split_expense(
  p_id uuid,
  p_group_id uuid,
  p_expense_tx_id uuid,
  p_fee_tx_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_total_amount text,
  p_my_share text,
  p_fee_amount text default '0',
  p_occurred_at timestamptz default now(),
  p_due_at timestamptz default null,
  p_note text default '',
  p_tags text[] default '{}',
  p_split_mode text default 'equal',
  p_participants jsonb default '[]'::jsonb,
  p_rate_to_base text default null,
  p_updated_at timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_account public.accounts;
  v_category public.categories;
  v_fee_category uuid;
  v_total bigint;
  v_my_share bigint;
  v_fee bigint := 0;
  v_friends_sum bigint := 0;
  v_rate numeric;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_part jsonb;
  v_contact public.contacts;
  v_loan_id uuid;
  v_tx_id uuid;
  v_part_amt bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_note is null then
    raise exception 'Add a note' using errcode = '22023';
  end if;
  if p_split_mode not in ('equal', 'custom') then
    raise exception 'Invalid split mode' using errcode = '22023';
  end if;
  if p_total_amount is null or p_total_amount !~ '^\d{1,18}$' or p_total_amount::bigint <= 0 then
    raise exception 'Enter an amount' using errcode = '22023';
  end if;
  v_total := p_total_amount::bigint;

  if p_my_share is null or p_my_share !~ '^\d{1,18}$' then
    raise exception 'Invalid share amount' using errcode = '22023';
  end if;
  v_my_share := p_my_share::bigint;

  if p_fee_amount is not null and p_fee_amount <> '' then
    if p_fee_amount !~ '^\d{1,18}$' then
      raise exception 'Invalid fee' using errcode = '22023';
    end if;
    v_fee := p_fee_amount::bigint;
  end if;

  select * into v_account from public.accounts
  where id = p_account_id and user_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;
  if v_account.asset not in ('BDT', 'USD') then
    raise exception 'Splits support BDT and USD accounts only' using errcode = '22023';
  end if;

  select * into v_category from public.categories
  where id = p_category_id and user_id = v_uid and deleted_at is null and kind = 'expense';
  if not found then
    raise exception 'Pick an expense category' using errcode = '22023';
  end if;

  if v_fee > 0 then
    if v_account.type = 'cash' then
      raise exception 'Cash accounts can''t have a transaction fee' using errcode = '22023';
    end if;
    select id into v_fee_category from public.categories
    where user_id = v_uid and system_key = 'fees' and deleted_at is null;
    if not found then
      raise exception 'Fees & Charges category missing' using errcode = '55000';
    end if;
  end if;

  if p_participants is null or jsonb_typeof(p_participants) <> 'array' or jsonb_array_length(p_participants) = 0 then
    raise exception 'Pick at least one person to split with' using errcode = '22023';
  end if;

  for v_part in select * from jsonb_array_elements(p_participants) loop
    if (v_part ->> 'amount') is null or (v_part ->> 'amount') !~ '^\d{1,18}$' then
      raise exception 'Invalid participant share' using errcode = '22023';
    end if;
    v_part_amt := (v_part ->> 'amount')::bigint;
    if v_part_amt <= 0 then
      raise exception 'Each friend share must be positive' using errcode = '22023';
    end if;
    v_friends_sum := v_friends_sum + v_part_amt;
  end loop;

  if v_my_share + v_friends_sum <> v_total then
    raise exception 'Split shares must add up to the total bill' using errcode = '22023';
  end if;

  v_rate := public.resolve_rate_to_base(v_account.asset, p_rate_to_base);

  insert into public.split_expenses (
    id, user_id, group_id, account_id, asset, total_amount, my_share,
    category_id, occurred_at, due_at, note, split_mode, created_at, updated_at
  ) values (
    p_id, v_uid, p_group_id, v_account.id, v_account.asset, v_total, v_my_share,
    v_category.id, p_occurred_at, p_due_at, v_note, p_split_mode, p_updated_at, p_updated_at
  );

  if v_my_share > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, split_expense_id, source, created_at, updated_at
    ) values (
      p_expense_tx_id, v_uid, v_account.id, v_account.asset, 'expense',
      -v_my_share, public.to_base_at(-v_my_share, v_account.asset, v_rate), v_rate,
      v_category.id, p_occurred_at, v_note, p_group_id, p_id, 'manual', p_updated_at, p_updated_at
    );
    if p_tags is not null and array_length(p_tags, 1) > 0 then
      perform public.set_transaction_tags(p_expense_tx_id, p_tags, p_updated_at);
    end if;
  end if;

  if v_fee > 0 then
    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      category_id, occurred_at, note, group_id, split_expense_id, source, created_at, updated_at
    ) values (
      coalesce(p_fee_tx_id, gen_random_uuid()), v_uid, v_account.id, v_account.asset, 'fee',
      -v_fee, public.to_base_at(-v_fee, v_account.asset, v_rate), v_rate,
      v_fee_category, p_occurred_at, 'Transaction fee', p_group_id, p_id, 'manual', p_updated_at, p_updated_at
    );
  end if;

  for v_part in select * from jsonb_array_elements(p_participants) loop
    select * into v_contact from public.contacts
    where id = (v_part ->> 'contact_id')::uuid and user_id = v_uid and deleted_at is null;
    if not found then
      raise exception 'Unknown contact in split' using errcode = '22023';
    end if;

    v_part_amt := (v_part ->> 'amount')::bigint;
    v_loan_id := coalesce(nullif(v_part ->> 'loan_id', '')::uuid, gen_random_uuid());
    v_tx_id := coalesce(nullif(v_part ->> 'tx_id', '')::uuid, gen_random_uuid());

    insert into public.loans (
      id, user_id, contact_id, direction, account_id, asset, principal,
      opened_at, due_at, note, split_expense_id, created_at, updated_at
    ) values (
      v_loan_id, v_uid, v_contact.id, 'lent', v_account.id, v_account.asset, v_part_amt,
      p_occurred_at, p_due_at, 'Split: ' || v_note, p_id, p_updated_at, p_updated_at
    );

    insert into public.transactions (
      id, user_id, account_id, asset, kind, amount, base_amount, rate_to_base,
      occurred_at, note, group_id, loan_id, split_expense_id, source, created_at, updated_at
    ) values (
      v_tx_id, v_uid, v_account.id, v_account.asset, 'loan_out',
      -v_part_amt, public.to_base_at(-v_part_amt, v_account.asset, v_rate), v_rate,
      p_occurred_at, 'Split: ' || v_note, p_group_id, v_loan_id, p_id, 'manual', p_updated_at, p_updated_at
    );
  end loop;

  return true;
end;
$$;

revoke execute on function public.upsert_split_expense(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, timestamptz, text, text[], text, jsonb, text, timestamptz
) from public, anon;
grant execute on function public.upsert_split_expense(
  uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, timestamptz, timestamptz, text, text[], text, jsonb, text, timestamptz
) to authenticated;

create function public.delete_split_expense(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.split_expenses;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_row from public.split_expenses where id = p_id and user_id = v_uid for update;
  if not found or v_row.deleted_at is not null or v_row.updated_at >= p_updated_at then
    return false;
  end if;

  update public.split_expenses set deleted_at = p_updated_at, updated_at = p_updated_at where id = p_id;
  update public.loans
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where split_expense_id = p_id and user_id = v_uid and deleted_at is null;
  update public.transactions
  set deleted_at = p_updated_at, updated_at = p_updated_at
  where user_id = v_uid and deleted_at is null
    and (
      split_expense_id = p_id
      or loan_id in (select id from public.loans where split_expense_id = p_id and user_id = v_uid)
    );

  return true;
end;
$$;

revoke execute on function public.delete_split_expense(uuid, timestamptz) from public, anon;
grant execute on function public.delete_split_expense(uuid, timestamptz) to authenticated;

create function public.restore_split_expense(p_id uuid, p_updated_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.split_expenses;
  v_del timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_row from public.split_expenses where id = p_id and user_id = v_uid for update;
  if not found or v_row.deleted_at is null or v_row.updated_at >= p_updated_at then
    return false;
  end if;

  v_del := v_row.deleted_at;
  update public.split_expenses set deleted_at = null, updated_at = p_updated_at where id = p_id;
  update public.loans
  set deleted_at = null, updated_at = p_updated_at
  where split_expense_id = p_id and user_id = v_uid and deleted_at = v_del;
  update public.transactions
  set deleted_at = null, updated_at = p_updated_at
  where user_id = v_uid and deleted_at = v_del
    and (
      split_expense_id = p_id
      or loan_id in (select id from public.loans where split_expense_id = p_id and user_id = v_uid)
    );

  return true;
end;
$$;

revoke execute on function public.restore_split_expense(uuid, timestamptz) from public, anon;
grant execute on function public.restore_split_expense(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Update list_transactions to expose receivable/disbursement/split links
--    and collapse multi-leg receipt & split rows cleanly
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
  recurring_rule_id uuid,
  receivable_id uuid,
  disbursement_item_id uuid,
  split_expense_id uuid,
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
    t.source, t.updated_at, t.group_id, owner.kind, t.loan_id, t.recurring_rule_id,
    t.receivable_id, t.disbursement_item_id, t.split_expense_id,
    peer.account_id, peer.asset, peer.amount::text,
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
    order by o.kind in ('expense', 'transfer_out', 'trade_out', 'loan_out', 'repay_out', 'disburse_out') desc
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
    -- Collapse disburse_hold when paired with an income leg in the same receipt group.
    and not (
      t.kind = 'disburse_hold'
      and t.group_id is not null
      and exists (
        select 1 from public.transactions inc
        where inc.user_id = t.user_id
          and inc.group_id = t.group_id
          and inc.kind = 'income'
          and inc.deleted_at is null
      )
    )
    -- Collapse split_expense loan_out legs into the single expense row (or first loan_out if my_share = 0).
    and not (
      t.kind = 'loan_out'
      and t.split_expense_id is not null
      and (
        exists (
          select 1 from public.transactions se
          where se.user_id = t.user_id
            and se.split_expense_id = t.split_expense_id
            and se.kind = 'expense'
            and se.deleted_at is null
        )
        or exists (
          select 1 from public.transactions s2
          where s2.user_id = t.user_id
            and s2.split_expense_id = t.split_expense_id
            and s2.kind = 'loan_out'
            and s2.deleted_at is null
            and s2.id < t.id
        )
      )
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

-- ---------------------------------------------------------------------------
-- 6. Update reset_user_data() to wipe receivables & splits cleanly
-- ---------------------------------------------------------------------------

create or replace function public.reset_user_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  delete from public.transaction_tags where user_id = v_user_id;
  delete from public.recurring_reminder_log where user_id = v_user_id;
  delete from public.loan_reminder_log where user_id = v_user_id;
  delete from public.receivable_reminder_log where user_id = v_user_id;
  delete from public.budget_alert_log where user_id = v_user_id;
  delete from public.rollover_decisions where user_id = v_user_id;
  delete from public.report_insights where user_id = v_user_id;
  delete from public.daily_totals where user_id = v_user_id;
  delete from public.monthly_totals where user_id = v_user_id;
  delete from public.category_rules where user_id = v_user_id;

  delete from public.transactions where user_id = v_user_id;
  delete from public.recurring_rules where user_id = v_user_id;
  delete from public.loans where user_id = v_user_id;
  delete from public.split_expenses where user_id = v_user_id;
  delete from public.disbursement_items where user_id = v_user_id;
  delete from public.receivables where user_id = v_user_id;
  delete from public.contacts where user_id = v_user_id;

  delete from public.budgets where user_id = v_user_id;
  delete from public.tags where user_id = v_user_id;
  delete from public.account_balances where user_id = v_user_id;
  delete from public.accounts where user_id = v_user_id;

  delete from public.categories where user_id = v_user_id and parent_id is not null;
  delete from public.categories where user_id = v_user_id;
  perform public.seed_user_categories(v_user_id);
end;
$$;
