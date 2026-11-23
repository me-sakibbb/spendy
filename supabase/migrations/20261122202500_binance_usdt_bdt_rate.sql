-- Separate Binance USDT/BDT rate for crypto valuation (F33, decision 2026-11-23).
-- `fx_rates ('USDT', 'BDT')` comes from Binance's public currency API (`BDT_USD`) so crypto
-- holdings match what Binance displays in BDT, while `('USD', 'BDT')` stays on open.er-api.com
-- for USD fiat accounts. Falls back to `('USD', 'BDT')` if the USDT row isn't cached yet.

create or replace function public.base_rate(p_asset text)
returns numeric
language sql
stable
set search_path = ''
as $$
  with usd as (
    select rate from public.fx_rates where base = 'USD' and quote = 'BDT'
  ),
  usdt as (
    select coalesce(
      (select rate from public.fx_rates where base = 'USDT' and quote = 'BDT'),
      (select rate from usd)
    ) as rate
  )
  select case
    when p_asset = 'BDT' then 1::numeric
    when p_asset = 'USD' then (select rate from usd)
    when p_asset = 'USDT' then (select rate from usdt)
    else (
      select p.price_usdt * (select rate from usdt)
      from public.assets a
      join public.crypto_prices p on p.symbol = a.binance_symbol
      where a.code = p_asset
    )
  end;
$$;
