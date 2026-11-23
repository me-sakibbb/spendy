import { z } from 'zod'

import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { convertMinor, formatMinorUnits, impliedRate } from './money'
import { baseRate, toBase, type Rates } from './net-worth'
import { amountInputSchema } from './profile'
import { FUTURE_SKEW_MS, MAX_NOTE_LENGTH } from './transactions'

/**
 * Crypto holdings, average-cost P&L, conversions and FX override helpers (F33-F36).
 * Pure TypeScript, exact bigint minor units and decimal-string rates — never floats (T1).
 */

export type AssetKind = 'fiat' | 'crypto' | 'stock'

export type AssetInfo = {
  code: string
  kind: AssetKind
  scale: number
  name: string
  binanceSymbol: string | null
  marketSymbol?: string | null
  quoteCurrency?: 'USDT' | 'USD' | 'BDT' | null
}

/** One coin holding inside a crypto exchange account (F33, F34). */
export type CryptoHolding = {
  accountId: string
  asset: string
  name: string
  scale: number
  /** Minor units of `asset`. */
  balance: bigint
  /** Total average-cost basis in BDT poisha (F34). */
  costBase: bigint
}

export type HoldingMetrics = {
  /** Live price of 1 major unit in USDT (decimal string), or null when unavailable. */
  unitPriceUsdt: string | null
  /** Live price of 1 major unit in its native quote currency (USDT, USD, or BDT). */
  unitPriceQuote: string | null
  /** Native quote currency of this holding's live price. */
  quoteCurrency: 'USDT' | 'USD' | 'BDT' | null
  /** Live price of 1 major unit in BDT (decimal string), or null when unavailable. */
  unitPriceBase: string | null
  /** Current value of `balance` in BDT poisha, or null when rate is missing. */
  currentValueBase: bigint | null
  /** Average buy price per 1 major unit in BDT (decimal string), or null when balance/cost <= 0. */
  avgCostBasePerUnit: string | null
  /** Average buy price per 1 major unit in USDT (decimal string), or null when unavailable. */
  avgCostUsdtPerUnit: string | null
  /** Average buy price per 1 major unit in USD (decimal string), for US stocks. */
  avgCostUsdPerUnit: string | null
  /** `currentValueBase - costBase` in BDT poisha, or null when rate is missing. */
  unrealizedPnlBase: bigint | null
  /** Formatted percentage string like "+12.34%" or "-4.50%", or null when cost <= 0 or rate missing. */
  unrealizedPnlPct: string | null
  missingRate: boolean
}

export type CryptoPortfolioSummary = {
  /** Sum of live values in BDT poisha (partial if `missingRates` non-empty). */
  totalValueBase: bigint
  /** Sum of `costBase` across holdings with a live rate (so P&L compares apples to apples). */
  valuedCostBase: bigint
  /** Sum of `costBase` across all holdings. */
  totalCostBase: bigint
  /** `totalValueBase - valuedCostBase` in BDT poisha. */
  unrealizedPnlBase: bigint
  /** Formatted percentage string like "+6.12%", or null when `valuedCostBase <= 0n`. */
  unrealizedPnlPct: string | null
  missingRates: string[]
}

const RATE_PATTERN = /^\d{1,18}(?:\.\d{1,12})?$/

/** True when `input` is a valid positive decimal rate accepted by Postgres `resolve_rate_to_base`. */
export function isValidPositiveRate(input: string): boolean {
  const trimmed = input.trim()
  return RATE_PATTERN.test(trimmed) && /[1-9]/.test(trimmed)
}

/** Integer division rounding half away from zero (matches Postgres `round(numeric)`). */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n
  const n = negative ? -numerator : numerator
  const q = (n + denominator / 2n) / denominator
  return negative ? -q : q
}

function parseRateParts(rate: string): { numerator: bigint; scale: number } | null {
  const trimmed = rate.trim()
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed)
  if (!match) return null
  const [, whole = '', fraction = ''] = match
  return { numerator: BigInt(whole + fraction), scale: fraction.length }
}

/** Exact decimal-string division `a / b` rounded half away from zero to `decimals` places. */
export function divideRates(a: string, b: string, decimals = 8): string | null {
  const pa = parseRateParts(a)
  const pb = parseRateParts(b)
  if (!pa || !pb || pb.numerator === 0n) return null
  const scaled = divRound(
    pa.numerator * 10n ** BigInt(pb.scale + decimals),
    pb.numerator * 10n ** BigInt(pa.scale),
  )
  return formatMinorUnits(scaled, decimals).replace(/\.?0+$/, '') || '0'
}

/**
 * Formats a decimal-string rate for calm display: strips trailing zeros, keeps up to
 * `maxDecimals` places (preserving more precision for sub-1 coins like DOGE/TRX).
 */
export function formatRate(rate: string, maxDecimals = 2): string {
  const trimmed = rate.trim()
  if (!trimmed) return ''
  const [whole = '0', frac = ''] = trimmed.split('.')
  if (!frac) return whole
  const effectiveDecimals = whole === '0' ? Math.max(maxDecimals, 6) : maxDecimals
  const sliced = frac.slice(0, effectiveDecimals).replace(/0+$/, '')
  return sliced ? `${whole}.${sliced}` : whole
}

/** Formats signed percentage from `delta / base` as "+12.34%" or "-4.50%". Null when `base <= 0n`. */
export function formatPnlPercent(delta: bigint, base: bigint): string | null {
  if (base <= 0n) return null
  const hundredths = divRound(delta * 10_000n, base)
  const sign = hundredths > 0n ? '+' : ''
  return `${sign}${formatMinorUnits(hundredths, 2)}%`
}

/** USD-pegged stablecoins whose P&L / growth / loss isn't tracked like volatile coins. */
export function isStablecoin(asset: string): boolean {
  return asset === 'USDT'
}

/** Live price of 1 major unit in USDT, treating USDT and USD as 1. */
export function usdtUnitPrice(asset: string, rates: Rates): string | null {
  if (asset === 'USDT' || asset === 'USD') return '1'
  if (asset === BASE_CURRENCY) {
    const usdtBdt = rates.usdtBdt ?? rates.usdBdt
    return usdtBdt ? divideRates('1', usdtBdt, 12) : null
  }
  return rates.pricesUsdt[asset] ?? null
}

/** Computes live value, average cost per unit and unrealized P&L for one crypto or stock holding (F33, F34). */
export function holdingMetrics(holding: CryptoHolding, rates: Rates): HoldingMetrics {
  const stable = isStablecoin(holding.asset)
  const stockQuote = rates.stockPrices?.[holding.asset] ?? null
  const unitPriceUsdt = stockQuote ? null : usdtUnitPrice(holding.asset, rates)
  const unitPriceQuote = stockQuote ? stockQuote.price : unitPriceUsdt
  const quoteCurrency: HoldingMetrics['quoteCurrency'] = stockQuote
    ? stockQuote.currency
    : unitPriceUsdt
      ? 'USDT'
      : null
  const unitPriceBase = baseRate(holding.asset, rates)
  const currentValueBase = toBase(holding.balance, holding.asset, holding.scale, rates)

  const avgCostBasePerUnit =
    !stable && holding.balance > 0n && holding.costBase > 0n
      ? impliedRate(holding.balance, holding.scale, holding.costBase, FIAT_CURRENCIES.BDT.scale, 6)
      : null

  const cryptoBdt = rates.usdtBdt ?? rates.usdBdt
  const avgCostUsdtPerUnit =
    !stable && !stockQuote && avgCostBasePerUnit !== null && cryptoBdt
      ? divideRates(avgCostBasePerUnit, cryptoBdt, 6)
      : null
  const avgCostUsdPerUnit =
    !stable && stockQuote?.currency === 'USD' && avgCostBasePerUnit !== null && rates.usdBdt
      ? divideRates(avgCostBasePerUnit, rates.usdBdt, 6)
      : null

  const unrealizedPnlBase =
    !stable && currentValueBase !== null ? currentValueBase - holding.costBase : null
  const unrealizedPnlPct =
    unrealizedPnlBase !== null ? formatPnlPercent(unrealizedPnlBase, holding.costBase) : null

  return {
    unitPriceUsdt,
    unitPriceQuote,
    quoteCurrency,
    unitPriceBase,
    currentValueBase,
    avgCostBasePerUnit,
    avgCostUsdtPerUnit,
    avgCostUsdPerUnit,
    unrealizedPnlBase,
    unrealizedPnlPct,
    missingRate: currentValueBase === null && holding.balance !== 0n,
  }
}

/**
 * Summarizes total live value, cost basis and unrealized P&L across crypto holdings (F33, F34).
 * Stablecoins (USDT) count toward total value, but are excluded from cost basis and P&L.
 */
export function summarizeCryptoPortfolio(
  holdings: readonly CryptoHolding[],
  rates: Rates,
): CryptoPortfolioSummary {
  let totalValueBase = 0n
  let pnlValueBase = 0n
  let valuedCostBase = 0n
  let totalCostBase = 0n
  const missing = new Set<string>()

  for (const h of holdings) {
    if (h.balance === 0n && h.costBase === 0n) continue
    const stable = isStablecoin(h.asset)
    if (!stable) totalCostBase += h.costBase
    const value = toBase(h.balance, h.asset, h.scale, rates)
    if (value === null) {
      if (h.balance !== 0n) missing.add(h.asset)
      continue
    }
    totalValueBase += value
    if (!stable) {
      pnlValueBase += value
      valuedCostBase += h.costBase
    }
  }

  const unrealizedPnlBase = pnlValueBase - valuedCostBase
  return {
    totalValueBase,
    valuedCostBase,
    totalCostBase,
    unrealizedPnlBase,
    unrealizedPnlPct: formatPnlPercent(unrealizedPnlBase, valuedCostBase),
    missingRates: [...missing],
  }
}

/**
 * Estimates realized P&L for a crypto sell/swap before saving, mirroring the server's
 * `recompute_crypto_cost_basis` average-cost formula (F34, F36).
 */
export function estimateTradeRealizedPnl({
  holdingBalance,
  holdingCostBase,
  sellQty,
  proceedsBase,
}: {
  holdingBalance: bigint
  holdingCostBase: bigint
  sellQty: bigint
  proceedsBase: bigint
}): { removedCostBase: bigint; realizedPnlBase: bigint } | null {
  if (sellQty <= 0n) return null
  if (holdingBalance <= 0n || holdingCostBase <= 0n) {
    return { removedCostBase: 0n, realizedPnlBase: proceedsBase }
  }
  const removedQty = sellQty < holdingBalance ? sellQty : holdingBalance
  const removedCostBase = divRound(holdingCostBase * removedQty, holdingBalance)
  return {
    removedCostBase,
    realizedPnlBase: proceedsBase - removedCostBase,
  }
}

/**
 * Converts `amount` of `fromAsset` into `toAsset` minor units at live `rates` (F36 "Use live price").
 * Uses direct USDT prices when neither side is BDT to avoid FX round-trip rounding.
 */
export function convertAssetAmount({
  amount,
  fromAsset,
  fromScale,
  toAsset,
  toScale,
  rates,
}: {
  amount: bigint
  fromAsset: string
  fromScale: number
  toAsset: string
  toScale: number
  rates: Rates
}): bigint | null {
  if (amount <= 0n) return null
  if (fromAsset === toAsset) return amount

  let crossRate: string | null = null
  const fromStock = rates.stockPrices?.[fromAsset]
  const toStock = rates.stockPrices?.[toAsset]
  if (fromAsset === 'USD' && toStock?.currency === 'USD') {
    crossRate = divideRates('1', toStock.price, 12)
  } else if (toAsset === 'USD' && fromStock?.currency === 'USD') {
    crossRate = fromStock.price
  } else if (fromAsset === BASE_CURRENCY && toStock?.currency === 'BDT') {
    crossRate = divideRates('1', toStock.price, 12)
  } else if (toAsset === BASE_CURRENCY && fromStock?.currency === 'BDT') {
    crossRate = fromStock.price
  } else if (fromAsset !== BASE_CURRENCY && toAsset !== BASE_CURRENCY && !fromStock && !toStock) {
    const fromUsdt = usdtUnitPrice(fromAsset, rates)
    const toUsdt = usdtUnitPrice(toAsset, rates)
    if (fromUsdt && toUsdt) {
      crossRate = divideRates(fromUsdt, toUsdt, 12)
    }
  }
  if (!crossRate) {
    const fromBase = baseRate(fromAsset, rates)
    const toBaseRate = baseRate(toAsset, rates)
    if (fromBase && toBaseRate) {
      crossRate = divideRates(fromBase, toBaseRate, 12)
    }
  }
  if (!crossRate) return null
  return convertMinor(amount, fromScale, crossRate, toScale)
}

// ---------------------------------------------------------------------------
// Zod schemas (F33-F36)
// ---------------------------------------------------------------------------

/** Optional manual FX/asset rate input (BDT per 1 unit); empty means use live server rate (F35). */
export const optionalRateInputSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || isValidPositiveRate(v), 'Enter a positive rate like 122.45')

const occurredAtSchema = z
  .date()
  .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future')

const typedAmountSchema = amountInputSchema.refine(
  (v) => v.replaceAll(',', '') !== '',
  'Enter an amount',
)

/** Crypto / stock conversion & trade form (F36). */
export const tradeFormSchema = z
  .object({
    fromAccountId: z.guid('Pick a From account'),
    fromAsset: z.string().trim().min(1, 'Pick an asset'),
    toAccountId: z.guid('Pick a To account'),
    toAsset: z.string().trim().min(1, 'Pick an asset'),
    amount: typedAmountSchema,
    receivedAmount: typedAmountSchema,
    fee: amountInputSchema,
    occurredAt: occurredAtSchema,
    note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
    fromRate: optionalRateInputSchema,
    toRate: optionalRateInputSchema,
  })
  .refine((v) => !(v.fromAccountId === v.toAccountId && v.fromAsset === v.toAsset), {
    path: ['toAsset'],
    message: 'Pick a different asset or account',
  })

export type TradeFormInput = z.input<typeof tradeFormSchema>
export type TradeFormValues = z.output<typeof tradeFormSchema>

export const COST_CURRENCIES = ['USDT', 'BDT'] as const
export type CostCurrency = (typeof COST_CURRENCIES)[number]

export const STOCK_COST_CURRENCIES = ['USD', 'BDT'] as const
export type StockCostCurrency = (typeof STOCK_COST_CURRENCIES)[number]

/** Add existing crypto holding with optional average buy price (F33, F34). */
export const addHoldingFormSchema = z.object({
  asset: z.string().trim().min(1, 'Pick a coin'),
  quantity: typedAmountSchema,
  costCurrency: z.enum(COST_CURRENCIES),
  avgBuyPrice: amountInputSchema,
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export type AddHoldingFormInput = z.input<typeof addHoldingFormSchema>
export type AddHoldingFormValues = z.output<typeof addHoldingFormSchema>

/** Add existing stock holding with optional average buy price (US in USD/BDT, DSE in BDT). */
export const addStockHoldingFormSchema = z.object({
  asset: z.string().trim().min(1, 'Pick a stock'),
  quantity: typedAmountSchema,
  costCurrency: z.enum(STOCK_COST_CURRENCIES),
  avgBuyPrice: amountInputSchema,
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export type AddStockHoldingFormInput = z.input<typeof addStockHoldingFormSchema>
export type AddStockHoldingFormValues = z.output<typeof addStockHoldingFormSchema>
