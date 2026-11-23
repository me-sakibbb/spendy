import { createSpendyClient } from '@spendy/supabase'

import { supabaseEnv } from '@/lib/supabase/env'

const BINANCE_PRODUCTS_URL =
  'https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=false'
const BINANCE_TICKER_URL = 'https://api.binance.com/api/v3/ticker/price'
const TV_BANGLADESH_SCAN_URL = 'https://scanner.tradingview.com/bangladesh/scan'
const TV_AMERICA_SCAN_URL = 'https://scanner.tradingview.com/america/scan'
const YAHOO_SEARCH_URL = 'https://query1.finance.yahoo.com/v1/finance/search'
const YAHOO_CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart'
const STOCKCHARTBD_URL = 'https://stockchartbd.com/api/v1.php'

const CACHE_TTL_MS = 5 * 60_000
const FETCH_TIMEOUT_MS = 9_000

export type BinanceCoinEntry = {
  code: string
  name: string
  binanceSymbol: string | null
  priceUsdt: string
}

export type StockQuoteEntry = {
  code: string
  ticker: string
  name: string
  market: 'US' | 'DSE'
  exchange: string
  marketSymbol: string
  currency: 'USD' | 'BDT'
  price: string
}

type CacheBox<T> = { data: T; expiresAt: number }

let binanceCache: CacheBox<BinanceCoinEntry[]> | null = null
let dseCache: CacheBox<StockQuoteEntry[]> | null = null
let usTopCache: CacheBox<StockQuoteEntry[]> | null = null

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization')
  if (!header?.toLowerCase().startsWith('bearer ')) return null
  return header.slice(7).trim() || null
}

/** Authenticates a request carrying a Supabase access token in `Authorization: Bearer ...`. */
export async function requireBearerUser(request: Request) {
  const token = bearerToken(request)
  if (!token) {
    return { error: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const { url, anonKey } = supabaseEnv
  const caller = createSpendyClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await caller.auth.getUser(token)
  if (error || !data.user) {
    return { error: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  return { user: data.user, token }
}

function toPositiveDecimalString(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null
    // Avoid scientific notation for small decimals so Postgres numeric parses cleanly.
    const str = value.toFixed(10).replace(/\.?0+$/, '')
    return /^\d+(?:\.\d+)?$/.test(str) && /[1-9]/.test(str) ? str : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d{1,18}(?:\.\d{1,12})?$/.test(trimmed) && /[1-9]/.test(trimmed)) {
      return trimmed
    }
    const parsed = Number(trimmed)
    if (Number.isFinite(parsed) && parsed > 0) {
      return toPositiveDecimalString(parsed)
    }
  }
  return null
}

/**
 * Fetches live active Binance USDT trading coins (ticker, display name, live USDT price).
 * Cached in-memory for 5 minutes; falls back to Binance spot ticker API if bapi is unavailable.
 */
export async function fetchBinanceCoins(): Promise<BinanceCoinEntry[]> {
  const now = Date.now()
  if (binanceCache && now < binanceCache.expiresAt) {
    return binanceCache.data
  }

  const coins = new Map<string, BinanceCoinEntry>()
  coins.set('USDT', {
    code: 'USDT',
    name: 'Tether',
    binanceSymbol: null,
    priceUsdt: '1',
  })

  try {
    const res = await fetch(BINANCE_PRODUCTS_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (res.ok) {
      const body = (await res.json()) as {
        data?: {
          s?: string
          st?: string
          b?: string
          q?: string
          an?: string
          c?: string | number
          qv?: string | number
        }[]
      }
      const rows = (body.data ?? [])
        .filter((item) => item.q === 'USDT' && item.st === 'TRADING' && item.b && item.s)
        .sort((a, b) => Number(b.qv ?? 0) - Number(a.qv ?? 0))

      for (const item of rows) {
        const code = item.b!.trim().toUpperCase()
        const symbol = item.s!.trim().toUpperCase()
        const price = toPositiveDecimalString(item.c)
        if (!/^[A-Z0-9]{1,20}$/.test(code) || !price) continue
        if (!coins.has(code)) {
          coins.set(code, {
            code,
            name: (item.an?.trim() || code).slice(0, 60),
            binanceSymbol: symbol,
            priceUsdt: price,
          })
        }
      }
    }
  } catch {
    // Fall through to spot ticker fallback.
  }

  if (coins.size <= 1) {
    const res = await fetch(BINANCE_TICKER_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) {
      throw new Error(`Binance API unavailable (${res.status})`)
    }
    const tickers = (await res.json()) as { symbol?: string; price?: string }[]
    for (const item of tickers) {
      if (!item.symbol || !item.symbol.endsWith('USDT')) continue
      const code = item.symbol.slice(0, -4).toUpperCase()
      const price = toPositiveDecimalString(item.price)
      if (!/^[A-Z0-9]{1,20}$/.test(code) || !price || coins.has(code)) continue
      coins.set(code, {
        code,
        name: code,
        binanceSymbol: item.symbol.toUpperCase(),
        priceUsdt: price,
      })
    }
  }

  const list = [...coins.values()]
  binanceCache = { data: list, expiresAt: now + CACHE_TTL_MS }
  return list
}

type TvScanResponse = {
  data?: {
    s?: string
    d?: [string?, string?, number?, string?, string?]
  }[]
}

function mapTvRow(
  row: { s?: string; d?: [string?, string?, number?, string?, string?] },
  market: 'US' | 'DSE',
): StockQuoteEntry | null {
  const marketSymbol = row.s?.trim().toUpperCase()
  const ticker = row.d?.[0]?.trim().toUpperCase()
  const description = row.d?.[1]?.trim()
  const price = toPositiveDecimalString(row.d?.[2])
  const rawCurrency = row.d?.[3]?.trim().toUpperCase()
  const exchange = row.d?.[4]?.trim().toUpperCase() || (market === 'DSE' ? 'DSEBD' : 'NASDAQ')
  if (!marketSymbol || !ticker || !price) return null
  const currency: 'USD' | 'BDT' = market === 'DSE' || rawCurrency === 'BDT' ? 'BDT' : 'USD'
  return {
    code: `${market}:${ticker}`,
    ticker,
    name: (description || ticker).slice(0, 60),
    market,
    exchange,
    marketSymbol,
    currency,
    price,
  }
}

/** Fetches all live Dhaka Stock Exchange (DSEBD) stocks in BDT, cached 5 min. */
export async function fetchDseStocks(): Promise<StockQuoteEntry[]> {
  const now = Date.now()
  if (dseCache && now < dseCache.expiresAt) {
    return dseCache.data
  }

  const res = await fetch(TV_BANGLADESH_SCAN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      filter: [{ left: 'exchange', operation: 'equal', right: 'DSEBD' }],
      columns: ['name', 'description', 'close', 'currency', 'exchange'],
      sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
      range: [0, 500],
    }),
  })
  if (!res.ok) {
    throw new Error(`DSE stock API unavailable (${res.status})`)
  }
  const body = (await res.json()) as TvScanResponse
  const seen = new Set<string>()
  const list: StockQuoteEntry[] = []
  for (const row of body.data ?? []) {
    const mapped = mapTvRow(row, 'DSE')
    if (!mapped || seen.has(mapped.code)) continue
    seen.add(mapped.code)
    list.push(mapped)
  }

  dseCache = { data: list, expiresAt: now + CACHE_TTL_MS }
  return list
}

async function searchUsStocksYahoo(query: string): Promise<StockQuoteEntry[]> {
  const res = await fetch(
    `${YAHOO_SEARCH_URL}?q=${encodeURIComponent(query)}&quotesCount=12&newsCount=0`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
  )
  if (!res.ok) return []
  const body = (await res.json()) as {
    quotes?: {
      symbol?: string
      shortname?: string
      longname?: string
      exchDisp?: string
      quoteType?: string
    }[]
  }
  const equityRows = (body.quotes ?? [])
    .filter(
      (q) =>
        q.symbol &&
        /^[A-Z0-9.-]{1,12}$/.test(q.symbol) &&
        (q.quoteType === 'EQUITY' || q.quoteType === 'ETF'),
    )
    .slice(0, 8)

  const settled = await Promise.all(
    equityRows.map(async (q): Promise<StockQuoteEntry | null> => {
      try {
        const chartRes = await fetch(
          `${YAHOO_CHART_URL}/${encodeURIComponent(q.symbol!)}?interval=1d&range=1d`,
          {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            cache: 'no-store',
            signal: AbortSignal.timeout(5_000),
          },
        )
        if (!chartRes.ok) return null
        const chart = (await chartRes.json()) as {
          chart?: {
            result?: {
              meta?: {
                symbol?: string
                regularMarketPrice?: number
                currency?: string
                exchangeName?: string
                shortName?: string
              }
            }[]
          }
        }
        const meta = chart.chart?.result?.[0]?.meta
        const price = toPositiveDecimalString(meta?.regularMarketPrice)
        if (!price || meta?.currency !== 'USD') return null
        const ticker = q.symbol!.toUpperCase()
        const exRaw = (q.exchDisp || meta.exchangeName || 'NASDAQ').toUpperCase()
        const exchange = exRaw.includes('NYSE')
          ? 'NYSE'
          : exRaw.includes('AMEX') || exRaw.includes('ARCA')
            ? 'AMEX'
            : 'NASDAQ'
        return {
          code: `US:${ticker}`,
          ticker,
          name: (q.shortname || q.longname || meta.shortName || ticker).slice(0, 60),
          market: 'US',
          exchange,
          marketSymbol: `${exchange}:${ticker}`,
          currency: 'USD',
          price,
        }
      } catch {
        return null
      }
    }),
  )
  return settled.filter((s): s is StockQuoteEntry => s !== null)
}

/** Searches live US stocks & ETFs (NYSE, NASDAQ, AMEX) in USD with no seeding. */
export async function searchUsStocks(query: string): Promise<StockQuoteEntry[]> {
  const q = query.trim()
  const now = Date.now()
  if (!q && usTopCache && now < usTopCache.expiresAt) {
    return usTopCache.data
  }

  const baseFilters = [
    { left: 'type', operation: 'in_range', right: ['stock', 'fund'] },
    { left: 'exchange', operation: 'in_range', right: ['NASDAQ', 'NYSE', 'AMEX'] },
  ]
  const payload = q
    ? {
        filter: baseFilters,
        filter2: {
          operator: 'or',
          operands: [
            {
              operation: {
                operator: 'and',
                operands: [{ expression: { left: 'name', operation: 'match', right: q } }],
              },
            },
            {
              operation: {
                operator: 'and',
                operands: [{ expression: { left: 'description', operation: 'match', right: q } }],
              },
            },
          ],
        },
        columns: ['name', 'description', 'close', 'currency', 'exchange'],
        sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
        range: [0, 30],
      }
    : {
        filter: baseFilters,
        columns: ['name', 'description', 'close', 'currency', 'exchange'],
        sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
        range: [0, 40],
      }

  try {
    const res = await fetch(TV_AMERICA_SCAN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      body: JSON.stringify(payload),
    })
    if (res.ok) {
      const body = (await res.json()) as TvScanResponse
      const seen = new Set<string>()
      const list: StockQuoteEntry[] = []
      for (const row of body.data ?? []) {
        const mapped = mapTvRow(row, 'US')
        if (!mapped || seen.has(mapped.code)) continue
        seen.add(mapped.code)
        list.push(mapped)
      }
      if (!q && list.length > 0) {
        usTopCache = { data: list, expiresAt: now + CACHE_TTL_MS }
      }
      if (list.length > 0 || !q) {
        if (q) {
          const upper = q.toUpperCase()
          list.sort((a, b) => {
            const aExact = a.ticker === upper ? 0 : a.ticker.startsWith(upper) ? 1 : 2
            const bExact = b.ticker === upper ? 0 : b.ticker.startsWith(upper) ? 1 : 2
            return aExact - bExact
          })
        }
        return list
      }
    }
  } catch {
    // Fall through to Yahoo Finance fallback.
  }

  return q ? searchUsStocksYahoo(q) : []
}

/**
 * Batch-fetches live stock quotes for TradingView market symbols (e.g. `DSEBD:GP`, `NASDAQ:AAPL`).
 * Falls back to StockChartBD for DSE and Yahoo Finance for US if a symbol is missing.
 */
export async function fetchStockQuotesBySymbols(
  symbols: string[],
): Promise<{ symbol: string; price: string; currency: 'USD' | 'BDT' }[]> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) return []

  const dseSymbols = unique.filter((s) => s.startsWith('DSEBD:'))
  const usSymbols = unique.filter((s) => !s.startsWith('DSEBD:'))
  const results = new Map<string, { symbol: string; price: string; currency: 'USD' | 'BDT' }>()

  const scanBatch = async (url: string, tickers: string[], defaultCurrency: 'USD' | 'BDT') => {
    if (tickers.length === 0) return
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        body: JSON.stringify({
          symbols: { tickers },
          columns: ['name', 'description', 'close', 'currency', 'exchange'],
        }),
      })
      if (!res.ok) return
      const body = (await res.json()) as TvScanResponse
      for (const row of body.data ?? []) {
        const sym = row.s?.trim().toUpperCase()
        const price = toPositiveDecimalString(row.d?.[2])
        if (!sym || !price) continue
        const cur = row.d?.[3]?.toUpperCase() === 'BDT' ? 'BDT' : defaultCurrency
        results.set(sym, { symbol: sym, price, currency: cur })
      }
    } catch {
      // Fallbacks handled below.
    }
  }

  await Promise.all([
    scanBatch(TV_BANGLADESH_SCAN_URL, dseSymbols, 'BDT'),
    scanBatch(TV_AMERICA_SCAN_URL, usSymbols, 'USD'),
  ])

  // Fallback for any missing symbols
  const missingDse = dseSymbols.filter((s) => !results.has(s))
  const missingUs = usSymbols.filter((s) => !results.has(s))

  await Promise.all([
    ...missingDse.map(async (sym) => {
      const ticker = sym.slice('DSEBD:'.length)
      try {
        const res = await fetch(
          `${STOCKCHARTBD_URL}?endpoint=quote&symbol=${encodeURIComponent(ticker)}`,
          { cache: 'no-store', signal: AbortSignal.timeout(5_000) },
        )
        if (!res.ok) return
        const body = (await res.json()) as { ok?: boolean; quote?: { close?: number } }
        const price = toPositiveDecimalString(body.quote?.close)
        if (body.ok && price) results.set(sym, { symbol: sym, price, currency: 'BDT' })
      } catch {
        // Ignore single symbol failure.
      }
    }),
    ...missingUs.map(async (sym) => {
      const ticker = sym.includes(':') ? sym.slice(sym.indexOf(':') + 1) : sym
      try {
        const res = await fetch(
          `${YAHOO_CHART_URL}/${encodeURIComponent(ticker)}?interval=1d&range=1d`,
          {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            cache: 'no-store',
            signal: AbortSignal.timeout(5_000),
          },
        )
        if (!res.ok) return
        const body = (await res.json()) as {
          chart?: { result?: { meta?: { regularMarketPrice?: number } }[] }
        }
        const price = toPositiveDecimalString(body.chart?.result?.[0]?.meta?.regularMarketPrice)
        if (price) results.set(sym, { symbol: sym, price, currency: 'USD' })
      } catch {
        // Ignore single symbol failure.
      }
    }),
  ])

  return [...results.values()]
}
