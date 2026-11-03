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

/** True for a well-formed `YYYY-MM` month, e.g. from a request body. */
export function isMonth(value: unknown): value is Month {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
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

/** "October". */
export function formatMonthName(month: Month): string {
  return MONTH_NAMES[parseMonth(month).monthIndex] ?? ''
}

/** "Oct". */
export function formatMonthShort(month: Month): string {
  return formatMonthName(month).slice(0, 3)
}

/** Today in Dhaka, e.g. "Sun, 25 Oct". */
export function formatDayLabel(now: Date = new Date()): string {
  const d = dhakaDate(now)
  const month = MONTH_NAMES[d.getUTCMonth()]?.slice(0, 3) ?? ''
  return `${WEEKDAY_SHORT[d.getUTCDay()] ?? ''}, ${d.getUTCDate()} ${month}`
}

/** A Dhaka calendar day as `YYYY-MM-DD`. */
export type DayKey = `${number}-${string}-${string}`

/** The Dhaka day an instant falls on. */
export function dayKey(at: Date | string): DayKey {
  const d = dhakaDate(typeof at === 'string' ? new Date(at) : at)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${mm}-${dd}`
}

/** `day` moved by `delta` calendar days (negative goes back). */
export function shiftDay(day: DayKey, delta: number): DayKey {
  const [year = 0, mm = 1, dd = 1] = day.split('-').map(Number)
  const d = new Date(Date.UTC(year, mm - 1, dd + delta))
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const date = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${m}-${date}`
}

/** Short weekday of a Dhaka day, e.g. "Tue". */
export function formatWeekdayShort(day: DayKey): string {
  const [year = 0, mm = 1, dd = 1] = day.split('-').map(Number)
  return WEEKDAY_SHORT[new Date(Date.UTC(year, mm - 1, dd)).getUTCDay()] ?? ''
}

/** UTC instant of Dhaka midnight at the start of a calendar day. */
function dhakaMidnight(year: number, monthIndex: number, day: number) {
  return new Date(Date.UTC(year, monthIndex, day) - DHAKA_OFFSET_MS)
}

/** `[start, end)` of a month in Dhaka as ISO instants, for `occurred_at` range queries. */
export function monthRange(month: Month): { start: string; end: string } {
  const { year, monthIndex } = parseMonth(month)
  return {
    start: dhakaMidnight(year, monthIndex, 1).toISOString(),
    end: dhakaMidnight(year, monthIndex + 1, 1).toISOString(),
  }
}

/** `[start, end)` covering Dhaka days `from` through `to` inclusive. */
export function dayRange(from: DayKey, to: DayKey): { start: string; end: string } {
  const [fy = 0, fm = 1, fd = 1] = from.split('-').map(Number)
  const [ty = 0, tm = 1, td = 1] = to.split('-').map(Number)
  return {
    start: dhakaMidnight(fy, fm - 1, fd).toISOString(),
    end: dhakaMidnight(ty, tm - 1, td + 1).toISOString(),
  }
}

/** Activity day headings: "Today", "Yesterday", "Sun, 25 Oct", or "Sun, 25 Oct 2025" in other years. */
export function formatDayHeading(day: DayKey, now: Date = new Date()): string {
  const today = dayKey(now)
  if (day === today) return 'Today'
  if (day === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return 'Yesterday'
  const [year = 0, mm = 1, dd = 1] = day.split('-').map(Number)
  const label = formatDayLabel(dhakaMidnight(year, mm - 1, dd))
  return year === Number(today.slice(0, 4)) ? label : `${label} ${year}`
}

/** Dhaka wall-clock time, e.g. "2:05 PM". */
export function formatTime(at: Date | string): string {
  const d = dhakaDate(typeof at === 'string' ? new Date(at) : at)
  const hours = d.getUTCHours()
  const minutes = String(d.getUTCMinutes()).padStart(2, '0')
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}

/** Dhaka wall time as a `datetime-local` value, e.g. "2026-10-29T14:05". */
export function toDhakaInput(at: Date): string {
  return dhakaDate(at).toISOString().slice(0, 16)
}

/** Parses a `datetime-local` value as Dhaka wall time; null when it isn't one. */
export function fromDhakaInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const utc = Date.parse(`${value}:00Z`)
  return Number.isNaN(utc) ? null : new Date(utc - DHAKA_OFFSET_MS)
}

/** Dhaka midnight starting `day`, as a Date (for date pickers). */
export function dayStart(day: DayKey): Date {
  const [year = 0, mm = 1, dd = 1] = day.split('-').map(Number)
  return dhakaMidnight(year, mm - 1, dd)
}

/** Number of days in a month, e.g. 30 for "2026-11". */
export function daysInMonth(month: Month): number {
  const { year, monthIndex } = parseMonth(month)
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

/** Days left in the current Dhaka month, today included (safe-to-spend divisor, F19). */
export function daysLeftInMonth(now: Date = new Date()): number {
  const d = dhakaDate(now)
  return daysInMonth(currentMonth(now)) - d.getUTCDate() + 1
}

/** A month as the SQL `date` of its 1st, e.g. "2026-11" -> "2026-11-01". */
export function monthDate(month: Month): string {
  return `${month}-01`
}

/** The month of a SQL `date` (or `YYYY-MM-DD` day), e.g. "2026-11-01" -> "2026-11". */
export function monthOfDate(date: string): Month {
  return date.slice(0, 7) as Month
}

/** Milliseconds until the next Dhaka midnight, for refreshing day-based numbers. */
export function msUntilNextDay(now: Date = new Date()): number {
  const d = dhakaDate(now)
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
  return next - d.getTime()
}
