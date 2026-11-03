-- Reports (F23-F26). The reports themselves read daily/monthly totals (4.8); this migration adds
-- what the monthly summary's cloud AI insight needs (system-design 4.7 and 9): per-user AI rate
-- limiting and a per-month insight cache. Both are server-derived, so they are not synced.

-- ---------------------------------------------------------------------------
-- ai_usage (4.7): one row per cloud AI call, for per-user rate limits (T3). Clients can read
-- their own rows but never write or delete them; use_ai_quota is the only writer.
-- ---------------------------------------------------------------------------

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('insight', 'parse', 'categorize')),
  created_at timestamptz not null default now()
);

create index ai_usage_user_kind_time on public.ai_usage (user_id, kind, created_at desc);

alter table public.ai_usage enable row level security;

create policy "ai_usage: select own" on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));

-- Claims one AI call of `p_kind` for the caller: true (and recorded) while the caller has made
-- fewer than `p_daily_limit` such calls in the last 24 hours, else false.
create function public.use_ai_quota(p_kind text, p_daily_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_used int;
begin
  if v_user_id is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- One claim at a time per user, so parallel requests can't both pass the check.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_user_id::text, 0));
  select count(*) into v_used
  from public.ai_usage
  where user_id = v_user_id and kind = p_kind and created_at > now() - interval '24 hours';
  if v_used >= p_daily_limit then
    return false;
  end if;
  insert into public.ai_usage (user_id, kind) values (v_user_id, p_kind);
  return true;
end;
$$;

revoke execute on function public.use_ai_quota(text, int) from public, anon;
grant execute on function public.use_ai_quota(text, int) to authenticated;

-- ---------------------------------------------------------------------------
-- report_insights: the latest AI insight per user and month (F23). `context_hash` identifies the
-- numbers it was written from, so the route regenerates only when they change.
-- ---------------------------------------------------------------------------

create table public.report_insights (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  text text not null check (char_length(text) between 1 and 400),
  context_hash text not null,
  model text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, month)
);

alter table public.report_insights enable row level security;

create policy "report_insights: select own" on public.report_insights
  for select to authenticated using (user_id = (select auth.uid()));
create policy "report_insights: insert own" on public.report_insights
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "report_insights: update own" on public.report_insights
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
