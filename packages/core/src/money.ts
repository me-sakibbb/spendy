/**
 * Exact conversion between user-typed amounts and bigint minor units (T1).
 * Never goes through a JS number, so large or many-decimal values stay exact.
 */

const AMOUNT_PATTERN = /^(\d+)(?:\.(\d*))?$/

/**
 * Parses a non-negative decimal like "1,250.5" into minor units at `scale` decimals.
 * Thousands separators (commas) and surrounding spaces are ignored.
 * Returns null for anything that isn't a plain amount or has more decimals than `scale`.
 */
export function parseAmount(input: string, scale: number): bigint | null {
  const match = AMOUNT_PATTERN.exec(input.trim().replaceAll(',', ''))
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
