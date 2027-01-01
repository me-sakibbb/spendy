-- F40: Daily net worth snapshots (docs/system-design.md 4.8, 8).
-- Stores one end-of-day BDT poisha snapshot per user per Asia/Dhaka day, populated by a
-- daily pg_cron job (23:55 Dhaka) and refreshed for today when the client views Reports.

create table public.net_worth_snapshots (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  total_base bigint not null,
  accounts_base bigint not null default 0,
  receivables_base bigint not null default 0,
  payables_base bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.net_worth_snapshots enable row level security;

create policy "net_worth_snapshots: select own" on public.net_worth_snapshots
  for select to authenticated using (user_id = (select auth.uid()));

-- Client upsert for today's live net worth (includes receivables/disbursements/splits).
create or replace function public.upsert_net_worth_snapshot(
  p_day date,
  p_total_base text,
  p_accounts_base text default '0',
  p_receivables_base text default '0',
  p_payables_base text default '0'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_day > v_today + 1 then
    raise exception 'Snapshot date cannot be in the future';
  end if;

  insert into public.net_worth_snapshots (
    user_id,
    day,
    total_base,
    accounts_base,
    receivables_base,
    payables_base,
    updated_at
  )
  values (
    v_uid,
    p_day,
    p_total_base::bigint,
    p_accounts_base::bigint,
    p_receivables_base::bigint,
    p_payables_base::bigint,
    now()
  )
  on conflict (user_id, day) do update
  set total_base = excluded.total_base,
      accounts_base = excluded.accounts_base,
      receivables_base = excluded.receivables_base,
      payables_base = excluded.payables_base,
      updated_at = now();
end;
$$;

revoke all on function public.upsert_net_worth_snapshot(date, text, text, text, text) from public, anon;
grant execute on function public.upsert_net_worth_snapshot(date, text, text, text, text) to authenticated;

-- Server-side daily snapshot across all users (called by pg_cron at 23:55 Asia/Dhaka).
create or replace function public.snapshot_all_net_worth(
  p_day date default (now() at time zone 'Asia/Dhaka')::date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  with active_accounts as (
    select
      a.user_id,
      coalesce(sum(coalesce(public.to_base_at(ab.balance, ab.asset, public.base_rate(ab.asset)), 0)), 0)::bigint as accounts_base
    from public.accounts a
    left join public.account_balances ab on ab.account_id = a.id
    where a.deleted_at is null
      and a.archived_at is null
      and a.include_in_net_worth = true
    group by a.user_id
  ),
  loan_repayments as (
    select
      t.loan_id,
      coalesce(sum(abs(t.amount)), 0)::bigint as repaid
    from public.transactions t
    where t.loan_id is not null
      and t.deleted_at is null
      and t.kind in ('repay_in', 'repay_out', 'loan_writeoff')
    group by t.loan_id
  ),
  open_loans as (
    select
      l.user_id,
      coalesce(sum(
        case
          when l.direction = 'lent' then
            coalesce(public.to_base_at(greatest(0::bigint, l.principal - coalesce(lr.repaid, 0::bigint)), l.asset, public.base_rate(l.asset)), 0)
          else 0
        end
      ), 0)::bigint as receivables_base,
      coalesce(sum(
        case
          when l.direction = 'borrowed' then
            coalesce(public.to_base_at(greatest(0::bigint, l.principal - coalesce(lr.repaid, 0::bigint)), l.asset, public.base_rate(l.asset)), 0)
          else 0
        end
      ), 0)::bigint as payables_base
    from public.loans l
    left join loan_repayments lr on lr.loan_id = l.id
    where l.deleted_at is null
    group by l.user_id
  )
  insert into public.net_worth_snapshots (
    user_id,
    day,
    total_base,
    accounts_base,
    receivables_base,
    payables_base,
    updated_at
  )
  select
    aa.user_id,
    p_day,
    aa.accounts_base + coalesce(ol.receivables_base, 0) - coalesce(ol.payables_base, 0),
    aa.accounts_base,
    coalesce(ol.receivables_base, 0),
    coalesce(ol.payables_base, 0),
    now()
  from active_accounts aa
  left join open_loans ol on ol.user_id = aa.user_id
  on conflict (user_id, day) do update
  set total_base = excluded.total_base,
      accounts_base = excluded.accounts_base,
      receivables_base = excluded.receivables_base,
      payables_base = excluded.payables_base,
      updated_at = now();
end;
$$;

revoke all on function public.snapshot_all_net_worth(date) from public, anon, authenticated;

-- Daily cron at 23:55 Asia/Dhaka (17:55 UTC).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'snapshot-daily-net-worth') then
      perform cron.unschedule('snapshot-daily-net-worth');
    end if;
    perform cron.schedule(
      'snapshot-daily-net-worth',
      '55 17 * * *',
      $cron$ select public.snapshot_all_net_worth() $cron$
    );
  end if;
end;
$$;

-- Log today's initial snapshot immediately.
select public.snapshot_all_net_worth();
