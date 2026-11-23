import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { convertMinor, multiplyRates } from './money'

/** One cached stock quote in its native market currency (USD for US, BDT for DSE). */
export type StockPriceQuote = {
  price: string
  currency: 'USD' | 'BDT'
}

/** Latest cached rates: USD/BDT, Binance USDT/BDT, crypto USDT prices and stock prices. */
export type Rates = {
  usdBdt: string | null
  /** Binance BDT_USD rate for crypto valuation; falls back to `usdBdt` when absent. */
  usdtBdt?: string | null
  /** Keyed by crypto asset code, e.g. { BTC: '65000.5' }. */
  pricesUsdt: Record<string, string>
  /** Keyed by stock asset code, e.g. { 'US:AAPL': { price: '342.56', currency: 'USD' } }. */
  stockPrices?: Record<string, StockPriceQuote>
}

/**
 * BDT per one major unit of `asset`, or null when no rate is cached yet.
 * USD uses `usdBdt` (open.er-api.com); USDT and crypto coins use Binance's `usdtBdt` rate
 * (falling back to `usdBdt`); DSE stocks are directly in BDT and US stocks multiply by `usdBdt`.
 * Mirrors `public.base_rate` in SQL.
 */
export function baseRate(asset: string, rates: Rates): string | null {
  if (asset === BASE_CURRENCY) return '1'
  if (asset === 'USD') return rates.usdBdt
  const stock = rates.stockPrices?.[asset]
  if (stock) {
    if (stock.currency === 'BDT') return stock.price
    return rates.usdBdt ? multiplyRates(stock.price, rates.usdBdt) : null
  }
  const cryptoBdt = rates.usdtBdt ?? rates.usdBdt
  if (!cryptoBdt) return null
  if (asset === 'USDT') return cryptoBdt
  const price = rates.pricesUsdt[asset]
  return price ? multiplyRates(price, cryptoBdt) : null
}

/** Minor units of `asset` -> BDT poisha at the latest rate; null when the rate is missing. */
export function toBase(amount: bigint, asset: string, scale: number, rates: Rates) {
  const rate = baseRate(asset, rates)
  return rate === null ? null : convertMinor(amount, scale, rate, FIAT_CURRENCIES.BDT.scale)
}

export type Holding = {
  accountId: string
  asset: string
  scale: number
  balance: bigint
  /** Average-cost basis in BDT poisha (F34, populated for crypto holdings). */
  costBase?: bigint
  /** False for archived accounts and accounts excluded from net worth. */
  counted: boolean
}

export type NetWorth = {
  /** BDT poisha. Partial when `missingRates` isn't empty. */
  total: bigint
  /** BDT poisha per account (all holdings, counted or not); null when a rate is missing. */
  byAccount: Map<string, bigint | null>
  /** Assets held in counted accounts that have no rate yet. */
  missingRates: string[]
}

/**
 * Net worth (F6) = counted account balances valued in BDT + receivables − payables.
 * Lending and repaying move value between accounts and receivables/payables, so they never
 * change the total. Receivables and payables are BDT poisha (0 until loans land, F28).
 */
export function netWorth({
  holdings,
  rates,
  receivables = 0n,
  payables = 0n,
}: {
  holdings: Holding[]
  rates: Rates
  receivables?: bigint
  payables?: bigint
}): NetWorth {
  const byAccount = new Map<string, bigint | null>()
  const missing = new Set<string>()
  let total = receivables - payables

  for (const h of holdings) {
    const value = toBase(h.balance, h.asset, h.scale, rates)
    const previous = byAccount.get(h.accountId)
    byAccount.set(
      h.accountId,
      value === null || previous === null ? null : (previous ?? 0n) + value,
    )
    if (!h.counted) continue
    if (value === null) missing.add(h.asset)
    else total += value
  }

  return { total, byAccount, missingRates: [...missing] }
}
