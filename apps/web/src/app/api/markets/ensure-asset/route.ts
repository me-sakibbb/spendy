import {
  fetchBinanceCoins,
  fetchDseStocks,
  fetchStockQuotesBySymbols,
  requireBearerUser,
  searchUsStocks,
} from '@/lib/markets'
import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureServerEvent } from '@/lib/posthog-server'
import { createAdminClient } from '@/lib/supabase/admin'

type EnsureBody =
  | {
      kind: 'crypto'
      code: string
      name?: string
      binanceSymbol?: string | null
    }
  | {
      kind: 'stock'
      code: string
      ticker?: string
      name?: string
      market: 'US' | 'DSE'
      marketSymbol?: string
    }

const CRYPTO_CODE_RE = /^[A-Z0-9]{1,20}$/
const STOCK_CODE_RE = /^(US|DSE):[A-Z0-9._-]{1,18}$/
const SIX_DECIMAL_COINS = new Set(['USDT', 'USDC', 'XRP', 'ADA', 'TRX'])

/**
 * Ensures a live Binance coin or US/DSE stock exists in `public.assets` (and has a fresh cached
 * price in `crypto_prices` or `stock_prices`) right before a user records a holding or trade.
 * Verifies every asset against live upstream market APIs — no manual seeding required.
 */
export async function POST(request: Request) {
  const auth = await requireBearerUser(request)
  if ('error' in auth) return auth.error

  let body: EnsureBody
  try {
    body = (await request.json()) as EnsureBody
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 })
  }

  let admin
  try {
    admin = createAdminClient()
  } catch {
    return Response.json({ error: 'Server configuration unavailable' }, { status: 503 })
  }

  const nowIso = new Date().toISOString()

  if (body.kind === 'crypto') {
    const code = (body.code ?? '').trim().toUpperCase()
    if (!CRYPTO_CODE_RE.test(code)) {
      return Response.json({ error: 'Invalid crypto symbol' }, { status: 400 })
    }

    const coins = await fetchBinanceCoins().catch(() => [])
    const match = coins.find((c) => c.code === code)
    if (!match && code !== 'USDT') {
      return Response.json({ error: `${code} was not found on Binance` }, { status: 404 })
    }

    const name = (match?.name || body.name?.trim() || code).slice(0, 60)
    const binanceSymbol = code === 'USDT' ? null : (match?.binanceSymbol ?? `${code}USDT`)
    const scale = SIX_DECIMAL_COINS.has(code) ? 6 : 8

    const { error: assetError } = await admin.from('assets').upsert(
      {
        code,
        kind: 'crypto',
        scale,
        name,
        binance_symbol: binanceSymbol,
        quote_currency: 'USDT',
      },
      { onConflict: 'code' },
    )
    if (assetError) {
      return Response.json({ error: assetError.message }, { status: 500 })
    }

    if (binanceSymbol && match?.priceUsdt) {
      await admin.from('crypto_prices').upsert({
        symbol: binanceSymbol,
        price_usdt: match.priceUsdt as unknown as number,
        fetched_at: nowIso,
      })
    }

    await captureServerEvent(auth.user.id, 'market_asset_verified', {
      asset_kind: 'crypto',
      quote_currency: 'USDT',
    })
    logPostHogInfo('market asset verified', { asset_kind: 'crypto', quote_currency: 'USDT' })
    flushPostHogLogsAfterResponse()

    return Response.json({
      code,
      kind: 'crypto',
      scale,
      name,
      binanceSymbol,
      quoteCurrency: 'USDT',
      price: match?.priceUsdt ?? '1',
    })
  }

  if (body.kind === 'stock') {
    const code = (body.code ?? '').trim().toUpperCase()
    if (!STOCK_CODE_RE.test(code)) {
      return Response.json({ error: 'Invalid stock ticker' }, { status: 400 })
    }
    const market = code.startsWith('DSE:') ? 'DSE' : 'US'
    const ticker = code.slice(code.indexOf(':') + 1)

    let marketSymbol = body.marketSymbol?.trim().toUpperCase() || ''
    let name = body.name?.trim() || ''
    let price: string | null = null
    let currency: 'USD' | 'BDT' = market === 'DSE' ? 'BDT' : 'USD'

    if (market === 'DSE') {
      const dse = await fetchDseStocks().catch(() => [])
      const match = dse.find((s) => s.code === code || s.ticker === ticker)
      if (match) {
        marketSymbol = match.marketSymbol
        name = match.name
        price = match.price
        currency = 'BDT'
      } else if (marketSymbol) {
        const quotes = await fetchStockQuotesBySymbols([marketSymbol])
        if (quotes[0]) {
          price = quotes[0].price
          currency = quotes[0].currency
        }
      }
    } else {
      if (marketSymbol) {
        const quotes = await fetchStockQuotesBySymbols([marketSymbol])
        if (quotes[0]) {
          price = quotes[0].price
          currency = quotes[0].currency
        }
      }
      if (!price || !marketSymbol) {
        const matches = await searchUsStocks(ticker).catch(() => [])
        const exact = matches.find((s) => s.code === code || s.ticker === ticker)
        if (exact) {
          marketSymbol = exact.marketSymbol
          name = exact.name
          price = exact.price
          currency = exact.currency
        }
      }
    }

    if (!marketSymbol || !price) {
      return Response.json({ error: `Could not verify live quote for ${ticker}` }, { status: 404 })
    }

    const displayName = (name || ticker).slice(0, 60)
    const scale = market === 'DSE' ? 2 : 4

    const { error: assetError } = await admin.from('assets').upsert(
      {
        code,
        kind: 'stock',
        scale,
        name: displayName,
        binance_symbol: null,
        market_symbol: marketSymbol,
        quote_currency: currency,
      },
      { onConflict: 'code' },
    )
    if (assetError) {
      return Response.json({ error: assetError.message }, { status: 500 })
    }

    await admin.from('stock_prices').upsert({
      symbol: marketSymbol,
      price: price as unknown as number,
      currency,
      fetched_at: nowIso,
    })

    await captureServerEvent(auth.user.id, 'market_asset_verified', {
      asset_kind: 'stock',
      market,
      quote_currency: currency,
    })
    logPostHogInfo('market asset verified', {
      asset_kind: 'stock',
      market,
      quote_currency: currency,
    })
    flushPostHogLogsAfterResponse()

    return Response.json({
      code,
      kind: 'stock',
      scale,
      name: displayName,
      marketSymbol,
      quoteCurrency: currency,
      price,
    })
  }

  return Response.json({ error: 'Unsupported asset kind' }, { status: 400 })
}
