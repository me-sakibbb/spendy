// Refreshes the cached USD/BDT rate, Binance USDT/BDT rate, crypto prices and stock prices (system-design 8, T5).
// Invoked by pg_cron through public.invoke_refresh_rates with ?only=fx or ?only=prices.
// Idempotent: each run upserts the latest value per pair or symbol.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const FX_URL = 'https://open.er-api.com/v6/latest/USD'
const BINANCE_URL = 'https://api.binance.com/api/v3/ticker/price'
const BINANCE_CURRENCY_URL =
  'https://www.binance.com/bapi/asset/v1/public/asset-service/product/currency'
const TV_BANGLADESH_SCAN_URL = 'https://scanner.tradingview.com/bangladesh/scan'
const TV_AMERICA_SCAN_URL = 'https://scanner.tradingview.com/america/scan'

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

async function refreshBinanceBdtRate() {
  try {
    const res = await fetch(BINANCE_CURRENCY_URL)
    if (!res.ok) return null
    const body = (await res.json()) as { data?: { pair?: string; rate?: number }[] }
    const rate = body.data?.find((item) => item.pair === 'BDT_USD')?.rate
    if (!rate || rate <= 0) return null
    const { error } = await supabase.from('fx_rates').upsert({
      base: 'USDT',
      quote: 'BDT',
      rate: String(rate),
      source: 'binance',
      fetched_at: new Date().toISOString(),
    })
    if (error) throw error
    return rate
  } catch (err) {
    console.warn('Binance BDT_USD refresh failed (will fall back to USD/BDT):', err)
    return null
  }
}

async function refreshStockPrices(stockSymbols: string[]) {
  if (stockSymbols.length === 0) return {}
  const dseSymbols = stockSymbols.filter((s) => s.startsWith('DSEBD:'))
  const usSymbols = stockSymbols.filter((s) => !s.startsWith('DSEBD:'))
  const updates: { symbol: string; price: string; currency: string; fetched_at: string }[] = []
  const fetchedAt = new Date().toISOString()

  const scan = async (url: string, tickers: string[], defaultCurrency: string) => {
    if (tickers.length === 0) return
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          symbols: { tickers },
          columns: ['name', 'description', 'close', 'currency'],
        }),
      })
      if (!res.ok) return
      const body = (await res.json()) as {
        data?: { s?: string; d?: [string?, string?, number?, string?] }[]
      }
      for (const row of body.data ?? []) {
        const sym = row.s?.trim().toUpperCase()
        const rawPrice = row.d?.[2]
        if (!sym || typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || rawPrice <= 0)
          continue
        const price = rawPrice.toFixed(10).replace(/\.?0+$/, '')
        const currency = row.d?.[3]?.toUpperCase() === 'BDT' ? 'BDT' : defaultCurrency
        updates.push({ symbol: sym, price, currency, fetched_at: fetchedAt })
      }
    } catch (err) {
      console.warn(`Stock refresh failed for ${url}:`, err)
    }
  }

  await Promise.all([
    scan(TV_BANGLADESH_SCAN_URL, dseSymbols, 'BDT'),
    scan(TV_AMERICA_SCAN_URL, usSymbols, 'USD'),
  ])

  if (updates.length > 0) {
    const { error } = await supabase.from('stock_prices').upsert(updates)
    if (error) throw error
  }
  return Object.fromEntries(updates.map((u) => [u.symbol, u.price]))
}

async function refreshPrices() {
  const [assetsRes, usdtBdt] = await Promise.all([
    supabase.from('assets').select('kind, binance_symbol, market_symbol'),
    refreshBinanceBdtRate(),
  ])
  if (assetsRes.error) throw assetsRes.error

  const symbols = (assetsRes.data ?? [])
    .map((a) => a.binance_symbol)
    .filter((s): s is string => Boolean(s))
  const stockSymbols = (assetsRes.data ?? [])
    .filter((a) => a.kind === 'stock' && a.market_symbol)
    .map((a) => a.market_symbol as string)

  const stockResult = await refreshStockPrices(stockSymbols)
  if (symbols.length === 0) {
    return { ...(usdtBdt ? { USDT_BDT: usdtBdt } : {}), ...stockResult }
  }

  let prices: { symbol: string; price: string }[] = []
  const res = await fetch(`${BINANCE_URL}?symbols=${encodeURIComponent(JSON.stringify(symbols))}`)
  if (res.ok) {
    // Binance returns prices as decimal strings, which keeps them exact.
    prices = (await res.json()) as { symbol: string; price: string }[]
  } else if (res.status === 400 && symbols.length > 1) {
    // One delisted or invalid symbol rejects the batch; fall back per symbol so valid coins stay fresh.
    const settled = await Promise.all(
      symbols.map(async (symbol) => {
        const one = await fetch(`${BINANCE_URL}?symbol=${encodeURIComponent(symbol)}`)
        if (!one.ok) {
          console.warn(`Skipping invalid Binance symbol: ${symbol} (${one.status})`)
          return null
        }
        return (await one.json()) as { symbol: string; price: string }
      }),
    )
    prices = settled.filter((p): p is { symbol: string; price: string } => p !== null)
    if (prices.length === 0) throw new Error('Binance request failed for all symbols')
  } else {
    throw new Error(`Binance request failed: ${res.status}`)
  }
  const fetchedAt = new Date().toISOString()

  const { error: upsertError } = await supabase
    .from('crypto_prices')
    .upsert(prices.map((p) => ({ symbol: p.symbol, price_usdt: p.price, fetched_at: fetchedAt })))
  if (upsertError) throw upsertError
  return {
    ...(usdtBdt ? { USDT_BDT: usdtBdt } : {}),
    ...Object.fromEntries(prices.map((p) => [p.symbol, p.price])),
    ...stockResult,
  }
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
