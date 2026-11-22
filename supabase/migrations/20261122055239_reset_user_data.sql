-- Reset all user financial data (F30): wipes ledger logs, loans, contacts, budgets, accounts,
-- tags, learned rules, cached insights and custom categories for auth.uid(), then re-seeds the
-- default categories so the profile feels like a fresh start while keeping login and profile.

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

  -- Child / derived tables first to respect foreign keys cleanly.
  delete from public.transaction_tags where user_id = v_user_id;
  delete from public.loan_reminder_log where user_id = v_user_id;
  delete from public.budget_alert_log where user_id = v_user_id;
  delete from public.rollover_decisions where user_id = v_user_id;
  delete from public.report_insights where user_id = v_user_id;
  delete from public.daily_totals where user_id = v_user_id;
  delete from public.monthly_totals where user_id = v_user_id;
  delete from public.category_rules where user_id = v_user_id;

  -- Ledger and loans.
  delete from public.transactions where user_id = v_user_id;
  delete from public.loans where user_id = v_user_id;
  delete from public.contacts where user_id = v_user_id;

  -- Budgets, tags, balances and accounts.
  delete from public.budgets where user_id = v_user_id;
  delete from public.tags where user_id = v_user_id;
  delete from public.account_balances where user_id = v_user_id;
  delete from public.accounts where user_id = v_user_id;

  -- Categories (subcategories before parents), then re-seed defaults.
  delete from public.categories where user_id = v_user_id and parent_id is not null;
  delete from public.categories where user_id = v_user_id;
  perform public.seed_user_categories(v_user_id);
end;
$$;

revoke all on function public.reset_user_data() from public, anon;
grant execute on function public.reset_user_data() to authenticated;

