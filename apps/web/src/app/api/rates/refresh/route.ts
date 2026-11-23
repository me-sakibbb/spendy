import { fetchStockQuotesBySymbols, requireBearerUser } from '@/lib/markets'
import { createAdminClient } from '@/lib/supabase/admin'

const FX_URL = 'https://open.er-api.com/v6/latest/USD'
const BINANCE_URL = 'https://api.binance.com/api/v3/ticker/price'
const BINANCE_CURRENCY_URL =
  'https://www.binance.com/bapi/asset/v1/public/asset-service/product/currency'
const FX_TTL_MS = 55 * 60_000
const PRICES_TTL_MS = 5 * 60_000
const FETCH_TIMEOUT_MS = 8_000

/**
 * Throttled server-side FX, crypto & stock price refresher (F33, F35, T5).
 * Keeps `fx_rates` (`USD/BDT` hourly via open.er-api.com, `USDT/BDT` every 5 min via Binance's
 * BDT_USD currency endpoint), `crypto_prices` (5-min via Binance spot API), and `stock_prices`
 * (5-min via TradingView for US & DSE stocks) fresh on demand.
 */
export async function POST(request: Request) {
  const auth = await requireBearerUser(request)
  if ('error' in auth) return auth.error

  let admin
  try {
    admin = createAdminClient()
  } catch {
    return Response.json({ refreshed: false, reason: 'service_role_unavailable' })
  }

  const now = Date.now()
  const [fxRows, priceRows, stockPriceRows, assetRows] = await Promise.all([
    admin
      .from('fx_rates')
      .select('base, fetched_at')
      .in('base', ['USD', 'USDT'])
      .eq('quote', 'BDT'),
    admin.from('crypto_prices').select('symbol, fetched_at'),
    admin.from('stock_prices').select('symbol, fetched_at'),
    admin.from('assets').select('kind, binance_symbol, market_symbol'),
  ])

  const usdRow = (fxRows.data ?? []).find((r) => r.base === 'USD')
  const usdtRow = (fxRows.data ?? []).find((r) => r.base === 'USDT')

  const fxAge = usdRow?.fetched_at ? now - Date.parse(usdRow.fetched_at) : Infinity
  const usdtAge = usdtRow?.fetched_at ? now - Date.parse(usdtRow.fetched_at) : Infinity
  const symbols = (assetRows.data ?? [])
    .map((a) => a.binance_symbol)
    .filter((s): s is string => Boolean(s))
  const stockSymbols = (assetRows.data ?? [])
    .filter((a) => a.kind === 'stock' && a.market_symbol)
    .map((a) => a.market_symbol!)

  const cachedBySymbol = new Map((priceRows.data ?? []).map((p) => [p.symbol, p.fetched_at]))
  const cachedStockBySymbol = new Map(
    (stockPriceRows.data ?? []).map((p) => [p.symbol, p.fetched_at]),
  )

  const needsPrices =
    symbols.length > 0 &&
    symbols.some((s) => {
      const ts = cachedBySymbol.get(s)
      return !ts || now - Date.parse(ts) >= PRICES_TTL_MS
    })
  const needsStocks =
    stockSymbols.length > 0 &&
    stockSymbols.some((s) => {
      const ts = cachedStockBySymbol.get(s)
      return !ts || now - Date.parse(ts) >= PRICES_TTL_MS
    })

  let refreshedFx = false
  let refreshedUsdt = false
  let refreshedPrices = false
  let refreshedStocks = false

  if (fxAge >= FX_TTL_MS) {
    try {
      const res = await fetch(FX_URL, {
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (res.ok) {
        const body = (await res.json()) as { result?: string; rates?: Record<string, number> }
        const rate = body.rates?.BDT
        if (body.result === 'success' && rate) {
          const { error } = await admin.from('fx_rates').upsert({
            base: 'USD',
            quote: 'BDT',
            rate: String(rate) as unknown as number,
            source: 'open.er-api.com',
            fetched_at: new Date().toISOString(),
          })
          if (!error) refreshedFx = true
        }
      }
    } catch {
      // Best-effort; cached rates remain untouched on upstream failure.
    }
  }

  if (usdtAge >= PRICES_TTL_MS) {
    try {
      const res = await fetch(BINANCE_CURRENCY_URL, {
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (res.ok) {
        const body = (await res.json()) as { data?: { pair?: string; rate?: number }[] }
        const bdtUsd = body.data?.find((item) => item.pair === 'BDT_USD')?.rate
        if (bdtUsd && bdtUsd > 0) {
          const { error } = await admin.from('fx_rates').upsert({
            base: 'USDT',
            quote: 'BDT',
            rate: String(bdtUsd) as unknown as number,
            source: 'binance',
            fetched_at: new Date().toISOString(),
          })
          if (!error) refreshedUsdt = true
        }
      }
    } catch {
      // Best-effort; falls back to USD/BDT automatically.
    }
  }

  if (needsPrices) {
    try {
      let prices: { symbol: string; price: string }[] = []
      const res = await fetch(
        `${BINANCE_URL}?symbols=${encodeURIComponent(JSON.stringify(symbols))}`,
        { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
      )
      if (res.ok) {
        prices = (await res.json()) as { symbol: string; price: string }[]
      } else if (res.status === 400 && symbols.length > 1) {
        const settled = await Promise.all(
          symbols.map(async (symbol) => {
            const one = await fetch(`${BINANCE_URL}?symbol=${encodeURIComponent(symbol)}`, {
              cache: 'no-store',
              signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            })
            if (!one.ok) return null
            return (await one.json()) as { symbol: string; price: string }
          }),
        )
        prices = settled.filter((p): p is { symbol: string; price: string } => p !== null)
      }
      if (prices.length > 0) {
        const fetchedAt = new Date().toISOString()
        const { error } = await admin.from('crypto_prices').upsert(
          prices.map((p) => ({
            symbol: p.symbol,
            price_usdt: p.price as unknown as number,
            fetched_at: fetchedAt,
          })),
        )
        if (!error) refreshedPrices = true
      }
    } catch {
      // Best-effort; cached prices remain untouched on upstream failure.
    }
  }

  if (needsStocks) {
    try {
      const quotes = await fetchStockQuotesBySymbols(stockSymbols)
      if (quotes.length > 0) {
        const fetchedAt = new Date().toISOString()
        const { error } = await admin.from('stock_prices').upsert(
          quotes.map((q) => ({
            symbol: q.symbol,
            price: q.price as unknown as number,
            currency: q.currency,
            fetched_at: fetchedAt,
          })),
        )
        if (!error) refreshedStocks = true
      }
    } catch {
      // Best-effort; cached stock prices remain untouched on upstream failure.
    }
  }

  return Response.json({
    refreshed: refreshedFx || refreshedUsdt || refreshedPrices || refreshedStocks,
    refreshedFx,
    refreshedUsdt,
    refreshedPrices,
    refreshedStocks,
  })
}
