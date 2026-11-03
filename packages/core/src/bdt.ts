/**
 * Display formatting for base-currency (BDT) amounts in poisha: budgets, safe-to-spend and
 * reports all use base amounts (system-design 3). Display only; math stays in bigint.
 */
import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { formatMoney } from './money'

const BDT_SCALE = FIAT_CURRENCIES.BDT.scale

/** "৳12,50,000.50". */
export function formatBdt(amount: bigint): string {
  return formatMoney(amount, BASE_CURRENCY, BDT_SCALE)
}

/** Whole taka for compact labels, e.g. "৳1,240" (poisha dropped, display only). */
export function formatBdtWhole(amount: bigint): string {
  return formatBdt(amount - (amount % 100n)).replace(/\.00$/, '')
}

/** Signed amount with an explicit +/−, e.g. "+৳2,300.00". */
export function formatSignedBdt(amount: bigint): string {
  return `${amount < 0n ? '−' : '+'}${formatBdt(amount < 0n ? -amount : amount)}`
}

/** Signed whole taka with an explicit +/−, e.g. "+৳2,300". */
export function formatSignedBdtWhole(amount: bigint): string {
  return `${amount < 0n ? '−' : '+'}${formatBdtWhole(amount < 0n ? -amount : amount)}`
}

/** One decimal, trailing ".0" dropped: 12n * 10 / 10 -> "1.2". */
function oneDecimal(amount: bigint, unit: bigint): string {
  const tenths = (amount * 10n) / unit
  const whole = tenths / 10n
  const fraction = tenths % 10n
  return fraction === 0n ? `${whole}` : `${whole}.${fraction}`
}

/**
 * Short labels for charts, in the Bangladeshi scale: "৳950", "৳40.5k", "৳1.2L" (lakh),
 * "৳3.4Cr" (crore). Truncated, never rounded up, so a label never overstates.
 */
export function formatBdtCompact(amount: bigint): string {
  const sign = amount < 0n ? '-' : ''
  const taka = (amount < 0n ? -amount : amount) / 100n
  if (taka < 1_000n) return `${sign}৳${taka}`
  if (taka < 100_000n) return `${sign}৳${oneDecimal(taka, 1_000n)}k`
  if (taka < 10_000_000n) return `${sign}৳${oneDecimal(taka, 100_000n)}L`
  return `${sign}৳${oneDecimal(taka, 10_000_000n)}Cr`
}
