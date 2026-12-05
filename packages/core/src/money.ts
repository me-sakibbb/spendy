/**
 * Exact conversion between user-typed amounts and bigint minor units (T1).
 * Never goes through a JS number, so large or many-decimal values stay exact.
 */

const AMOUNT_PATTERN = /^(\d+)(?:\.(\d*))?$/

/** Exact integer power of 10 as bigint without using the `**` operator (Hermes-safe). */
export function pow10(exponent: number): bigint {
  if (exponent <= 0) return 1n
  return BigInt(`1${'0'.repeat(exponent)}`)
}

/**
 * Parses a non-negative decimal like "1,250.5" into minor units at `scale` decimals.
 * Thousands separators (commas) and surrounding spaces are ignored.
 * Returns null for anything that isn't a plain amount or has more decimals than `scale`.
 */
export function parseAmount(input: string, scale: number): bigint | null {
  const match = AMOUNT_PATTERN.exec(input.trim().replace(/,/g, ''))
  if (!match) return null
  const [, whole = '', fraction = ''] = match
  if (fraction.length > scale) return null
  return BigInt(whole + fraction.padEnd(scale, '0'))
}

/** Formats minor units as a plain decimal string, e.g. 125050n at scale 2 -> "1250.50". */
export function formatMinorUnits(amount: bigint, scale: number): string {
  const negative = amount < 0n
  const digits = (negative ? -amount : amount).toString().padStart(scale + 1, '0')
  const whole = digits.slice(0, digits.length - scale)
  const fraction = scale > 0 ? `.${digits.slice(-scale)}` : ''
  return `${negative ? '-' : ''}${whole}${fraction}`
}

const RATE_PATTERN = /^(\d+)(?:\.(\d+))?$/

/** Integer division rounding half away from zero (Postgres `round(numeric)` does the same). */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n
  const n = negative ? -numerator : numerator
  const q = (n + denominator / 2n) / denominator
  return negative ? -q : q
}

/**
 * Converts minor units at `fromScale` into minor units at `toScale` using a decimal-string rate
 * (units of the target per one major unit of the source, e.g. "122.45" BDT per USD).
 * Exact: the rate is parsed as a decimal, never as a float. Rounds half away from zero.
 */
export function convertMinor(
  amount: bigint,
  fromScale: number,
  rate: string,
  toScale: number,
): bigint {
  const { numerator, scale } = parseRate(rate)
  return divRound(amount * numerator * pow10(toScale), pow10(scale + fromScale))
}

/**
 * The inverse of convertMinor: divides by the rate instead, e.g. BDT poisha -> USD cents with
 * the USD/BDT rate. Exact until the final half-away-from-zero rounding.
 */
export function convertMinorInverse(
  amount: bigint,
  fromScale: number,
  rate: string,
  toScale: number,
): bigint {
  const { numerator, scale } = parseRate(rate)
  if (numerator === 0n) throw new Error('Rate must be positive')
  return divRound(amount * pow10(toScale + scale), numerator * pow10(fromScale))
}

/** "122.45" -> 12245n at scale 2. */
function parseRate(rate: string) {
  const match = RATE_PATTERN.exec(rate.trim())
  if (!match) throw new Error(`Invalid rate: ${rate}`)
  const [, whole = '', fraction = ''] = match
  return { numerator: BigInt(whole + fraction), scale: fraction.length }
}

/**
 * Major units of the received asset per one major unit of the sent asset, e.g. $100 sent and
 * ৳12,245 received -> "122.45". At most `decimals` places, trailing zeros dropped. Null unless
 * both amounts are positive.
 */
export function impliedRate(
  sent: bigint,
  sentScale: number,
  received: bigint,
  receivedScale: number,
  decimals = 4,
): string | null {
  if (sent <= 0n || received <= 0n) return null
  const scaled = divRound(received * pow10(sentScale + decimals), sent * pow10(receivedScale))
  return formatMinorUnits(scaled, decimals).replace(/\.?0+$/, '')
}

/** Multiplies two decimal-string rates exactly, e.g. a coin's USDT price by USD/BDT. */
export function multiplyRates(a: string, b: string): string {
  const scale = 12
  const one = pow10(scale)
  const product = convertMinor(convertMinor(one, 0, a, 0), scale, b, scale)
  return formatMinorUnits(product, scale)
}

const CURRENCY_SYMBOLS: Record<string, string> = { BDT: '৳', USD: '$' }

/** Strips market prefixes like "US:AAPL" -> "AAPL" or "DSE:GP" -> "GP" for clean display. */
export function displayAssetCode(asset: string): string {
  const colon = asset.indexOf(':')
  return colon >= 0 ? asset.slice(colon + 1) : asset
}

/** Extracts stock market prefix when present ("US:AAPL" -> "US", "DSE:GP" -> "DSE"). */
export function assetMarket(asset: string): 'US' | 'DSE' | null {
  if (asset.startsWith('US:')) return 'US'
  if (asset.startsWith('DSE:')) return 'DSE'
  return null
}

/** "1250000" -> "12,50,000" (BDT, lakh/crore) or "1,250,000" (everything else). */
function groupDigits(whole: string, lakh: boolean) {
  if (!lakh) return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  if (whole.length <= 3) return whole
  const head = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${head},${whole.slice(-3)}`
}

/**
 * Formats minor units for display: "৳12,50,000.50", "$1,250.00", "0.0015 BTC", "10 AAPL".
 * BDT uses lakh/crore grouping; fiat keeps every decimal, stocks drop trailing zeros cleanly,
 * and crypto drops trailing zeros (keeping at least 2).
 */
export function formatMoney(amount: bigint, asset: string, scale: number): string {
  const plain = formatMinorUnits(amount < 0n ? -amount : amount, scale)
  const [whole = '0', rawFraction = ''] = plain.split('.')
  const symbol = CURRENCY_SYMBOLS[asset]
  const isStock = assetMarket(asset) !== null
  const fraction = symbol
    ? rawFraction
    : isStock
      ? rawFraction.replace(/0+$/, '')
      : rawFraction.replace(/0+$/, '').padEnd(2, '0')
  const number = `${groupDigits(whole, asset === 'BDT')}${fraction ? `.${fraction}` : ''}`
  const sign = amount < 0n ? '-' : ''
  return symbol ? `${sign}${symbol}${number}` : `${sign}${number} ${displayAssetCode(asset)}`
}

/** A key on the quick add amount keypad. */
export type AmountKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back'

/** At most 15 whole digits, well inside bigint minor units at any scale (T1). */
const MAX_WHOLE_DIGITS = 15

/**
 * The typed amount after one keypad press. Keeps a plain decimal string ("1250.5"): no leading
 * zeros, one point, at most `scale` decimals (no point when `scale` is 0). Ignored presses
 * return the input unchanged.
 */
export function applyAmountKey(input: string, key: AmountKey, scale: number): string {
  if (key === 'back') return input.slice(0, -1)
  const [whole = '', fraction] = input.split('.')
  if (key === '.') {
    if (scale === 0 || fraction !== undefined) return input
    return `${whole || '0'}.`
  }
  if (fraction !== undefined) {
    return fraction.length < scale ? input + key : input
  }
  if (whole === '0') return key
  return whole.length < MAX_WHOLE_DIGITS ? input + key : input
}

/** A typed amount for display while entering it, e.g. "125000.5" BDT -> "৳1,25,000.5". */
export function formatTypedAmount(input: string, asset: string): string {
  const [whole = '', fraction] = input.split('.')
  const grouped = groupDigits(whole || '0', asset === 'BDT')
  const number = fraction === undefined ? grouped : `${grouped}.${fraction}`
  const symbol = CURRENCY_SYMBOLS[asset]
  return symbol ? `${symbol}${number}` : `${number} ${displayAssetCode(asset)}`
}

/** Minor units as an editable typed amount without trailing zeros: 125050n at 2 -> "1250.5". */
export function toTypedAmount(amount: bigint, scale: number): string {
  const plain = formatMinorUnits(amount < 0n ? -amount : amount, scale)
  return plain.includes('.') ? plain.replace(/\.?0+$/, '') : plain
}

const USD_PEGGED_ASSETS = new Set(['USD', 'USDT', 'USDC'])

/** True when two distinct assets are pegged 1:1 to USD (e.g. USDT <-> USD, USDC <-> USD). */
export function isUsdStablecoinPair(assetA: string, assetB: string): boolean {
  return assetA !== assetB && USD_PEGGED_ASSETS.has(assetA) && USD_PEGGED_ASSETS.has(assetB)
}

/** Converts minor units at `fromScale` to `toScale` at 1:1 (rounding half away from zero). */
export function convertOneToOneMinor(
  amountMinor: bigint,
  fromScale: number,
  toScale: number,
): bigint {
  if (fromScale === toScale) return amountMinor
  if (toScale > fromScale) return amountMinor * pow10(toScale - fromScale)
  return divRound(amountMinor, pow10(fromScale - toScale))
}

/**
 * Converts a typed decimal string (e.g. "10.1256" USDT) at 1:1 to an editable typed string
 * rounded half away from zero to `toScale` decimal places. Returns "" for empty/zero/invalid.
 */
export function formatOneToOneTransferAmount(typedAmount: string, toScale: number): string {
  const cleaned = typedAmount.trim().replace(/,/g, '')
  const match = AMOUNT_PATTERN.exec(cleaned)
  if (!match) return ''
  const [, whole = '', fraction = ''] = match
  const fromScale = fraction.length
  const rawMinor = BigInt(whole + fraction)
  if (rawMinor === 0n) return ''
  const converted = convertOneToOneMinor(rawMinor, fromScale, toScale)
  return converted > 0n ? toTypedAmount(converted, toScale) : ''
}
