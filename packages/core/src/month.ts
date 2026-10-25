/**
 * Calendar months and days in APP_TIMEZONE (Asia/Dhaka). Bangladesh is a fixed UTC+06:00 with
 * no daylight saving, so the offset is applied directly instead of relying on Intl time zone
 * data being present on the device.
 */
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** A budget/report month as `YYYY-MM`. */
export type Month = `${number}-${string}`

/** Wall-clock date in Dhaka, read with the getUTC* methods. */
function dhakaDate(now: Date) {
  return new Date(now.getTime() + DHAKA_OFFSET_MS)
}

function toMonth(year: number, monthIndex: number): Month {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

function parseMonth(month: Month) {
  const [year, mm] = month.split('-').map(Number)
  return { year: year ?? 0, monthIndex: (mm ?? 1) - 1 }
}

/** The current month in Dhaka. */
export function currentMonth(now: Date = new Date()): Month {
  const d = dhakaDate(now)
  return toMonth(d.getUTCFullYear(), d.getUTCMonth())
}

/** `month` moved by `delta` months (negative goes back). */
export function shiftMonth(month: Month, delta: number): Month {
  const { year, monthIndex } = parseMonth(month)
  const total = year * 12 + monthIndex + delta
  return toMonth(Math.floor(total / 12), ((total % 12) + 12) % 12)
}

/** "October 2026". */
export function formatMonthLabel(month: Month): string {
  const { year, monthIndex } = parseMonth(month)
  return `${MONTH_NAMES[monthIndex] ?? ''} ${year}`
}

/** Today in Dhaka, e.g. "Sun, 25 Oct". */
export function formatDayLabel(now: Date = new Date()): string {
  const d = dhakaDate(now)
  const month = MONTH_NAMES[d.getUTCMonth()]?.slice(0, 3) ?? ''
  return `${WEEKDAY_SHORT[d.getUTCDay()] ?? ''}, ${d.getUTCDate()} ${month}`
}
