-- Email allowlist & invite-only access control (F1, F3, F32).
-- Follows docs/system-design.md sections 4.1 and 7.
-- Server/hook-only tables: never readable or writable directly by clients.

-- ---------------------------------------------------------------------------
-- app_settings (4.1): singleton global flags managed by admins
-- ---------------------------------------------------------------------------

create table public.app_settings (
  id smallint primary key default 1 check (id = 1),
  allowlist_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.app_settings enable row level security;

revoke all on table public.app_settings from public, anon, authenticated;
grant select on table public.app_settings to supabase_auth_admin;

create policy "app_settings: auth hook select" on public.app_settings
  for select to supabase_auth_admin
  using (true);

insert into public.app_settings (id, allowlist_enabled)
values (1, true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- allowed_emails (4.1): normalized emails permitted when allowlist is enabled
-- ---------------------------------------------------------------------------

create table public.allowed_emails (
  email text primary key check (
    email = lower(trim(email))
    and char_length(email) between 3 and 320
    and position('@' in email) > 1
  ),
  note text check (note is null or char_length(note) <= 200),
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.allowed_emails enable row level security;

revoke all on table public.allowed_emails from public, anon, authenticated;
grant select on table public.allowed_emails to supabase_auth_admin;

create policy "allowed_emails: auth hook select" on public.allowed_emails
  for select to supabase_auth_admin
  using (true);

-- Auto-seed every existing registered user so nobody already using the app is locked out.
insert into public.allowed_emails (email, note)
select distinct lower(trim(email)), 'Existing user (auto-added)'
from auth.users
where email is not null and trim(email) <> ''
on conflict (email) do nothing;

-- ---------------------------------------------------------------------------
-- before_user_created_hook: blocks unauthorized sign-ups (email & OAuth)
-- ---------------------------------------------------------------------------

create or replace function public.before_user_created_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_email text;
begin
  select allowlist_enabled into v_enabled
  from public.app_settings
  where id = 1;

  if not coalesce(v_enabled, true) then
    return '{}'::jsonb;
  end if;

  v_email := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
  if v_email <> '' and exists (
    select 1 from public.allowed_emails where email = v_email
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'This email is not authorized to use Spendy. Ask an admin to add your email.'
    )
  );
end;
$$;

revoke execute on function public.before_user_created_hook(jsonb) from public, anon, authenticated;
grant execute on function public.before_user_created_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- custom_access_token_hook: injects app_role AND enforces allowlist on login/refresh
-- Admins always retain access even if their email is removed from allowed_emails.
-- ---------------------------------------------------------------------------

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims jsonb;
  v_role text;
  v_enabled boolean;
  v_email text;
begin
  select role into v_role
  from public.user_roles
  where user_id = (event ->> 'user_id')::uuid;

  v_claims := coalesce(event -> 'claims', '{}'::jsonb);

  if coalesce(v_role, '') <> 'admin' then
    select allowlist_enabled into v_enabled
    from public.app_settings
    where id = 1;

    if coalesce(v_enabled, true) then
      v_email := lower(trim(coalesce(v_claims ->> 'email', '')));
      if v_email = '' or not exists (
        select 1 from public.allowed_emails where email = v_email
      ) then
        return jsonb_build_object(
          'error', jsonb_build_object(
            'http_code', 403,
            'message', 'This email is not authorized to use Spendy. Ask an admin to add your email.'
          )
        );
      end if;
    end if;
  end if;

  if v_role is not null then
    v_claims := jsonb_set(v_claims, '{app_role}', to_jsonb(v_role));
  else
    v_claims := v_claims - 'app_role';
  end if;

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- admin_revoke_sessions_for_email (service_role only):
-- Immediately invalidates active sessions for a non-admin user removed from the allowlist.
-- ---------------------------------------------------------------------------

create or replace function public.admin_revoke_sessions_for_email(p_email text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
  v_target text := lower(trim(coalesce(p_email, '')));
begin
  if v_target = '' then
    return 0;
  end if;

  delete from auth.sessions s
  where s.user_id in (
    select u.id
    from auth.users u
    where lower(trim(coalesce(u.email, ''))) = v_target
      and not exists (
        select 1 from public.user_roles r
        where r.user_id = u.id and r.role = 'admin'
      )
  );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.admin_revoke_sessions_for_email(text) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions_for_email(text) to service_role;
