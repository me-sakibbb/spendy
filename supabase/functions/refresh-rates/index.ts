// Refreshes the cached USD/BDT rate and crypto prices (system-design 8, T5).
// Invoked by pg_cron through public.invoke_refresh_rates with ?only=fx or ?only=prices.
// Idempotent: each run upserts the latest value per pair or symbol.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FX_URL = 'https://open.er-api.com/v6/latest/USD'
const BINANCE_URL = 'https://api.binance.com/api/v3/ticker/price'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
)

async function refreshFx() {
  const res = await fetch(FX_URL)
  if (!res.ok) throw new Error(`FX request failed: ${res.status}`)
  const body = (await res.json()) as { result?: string; rates?: Record<string, number> }
  const rate = body.rates?.BDT
  if (body.result !== 'success' || !rate) throw new Error('FX response has no BDT rate')

  const { error } = await supabase.from('fx_rates').upsert({
    base: 'USD',
    quote: 'BDT',
    // Sent as text so Postgres parses the decimal exactly.
    rate: String(rate),
    source: 'open.er-api.com',
    fetched_at: new Date().toISOString(),
  })
  if (error) throw error
  return { USD_BDT: rate }
}

async function refreshPrices() {
  const { data: assets, error } = await supabase
    .from('assets')
    .select('binance_symbol')
    .not('binance_symbol', 'is', null)
  if (error) throw error
  const symbols = assets.map((a) => a.binance_symbol as string)
  if (symbols.length === 0) return {}

  const res = await fetch(`${BINANCE_URL}?symbols=${encodeURIComponent(JSON.stringify(symbols))}`)
  if (!res.ok) throw new Error(`Binance request failed: ${res.status}`)
  // Binance returns prices as decimal strings, which keeps them exact.
  const prices = (await res.json()) as { symbol: string; price: string }[]
  const fetchedAt = new Date().toISOString()

  const { error: upsertError } = await supabase
    .from('crypto_prices')
    .upsert(prices.map((p) => ({ symbol: p.symbol, price_usdt: p.price, fetched_at: fetchedAt })))
  if (upsertError) throw upsertError
  return Object.fromEntries(prices.map((p) => [p.symbol, p.price]))
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Forbidden', { status: 403 })
  }

  const only = new URL(req.url).searchParams.get('only')
  try {
    const result = {
      ...(only !== 'prices' ? { fx: await refreshFx() } : {}),
      ...(only !== 'fx' ? { prices: await refreshPrices() } : {}),
    }
    return Response.json(result)
  } catch (err) {
    console.error(err)
    return Response.json({ error: String(err) }, { status: 502 })
  }
})
