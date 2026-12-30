import { z } from 'zod'

import { daysInMonth, dayKey, shiftDay, type DayKey, type Month } from './month'
import { ENTRY_KINDS } from './transactions'

export const RECURRING_FREQS = ['daily', 'weekly', 'monthly', 'yearly', 'custom'] as const
export type RecurringFreq = (typeof RECURRING_FREQS)[number]

export const RECURRING_FREQ_LABELS: Record<RecurringFreq, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  custom: 'Custom',
}

export const RECURRING_INTERVAL_UNITS = ['day', 'week', 'month', 'year'] as const
export type RecurringIntervalUnit = (typeof RECURRING_INTERVAL_UNITS)[number]

export const RECURRING_MODES = ['confirm', 'auto'] as const
export type RecurringMode = (typeof RECURRING_MODES)[number]

export const RECURRING_END_KINDS = ['never', 'on_date', 'after_count'] as const
export type RecurringEndKind = (typeof RECURRING_END_KINDS)[number]

export const REMIND_DAYS_OPTIONS = [0, 1, 3, 7] as const

export type RecurringDueState =
  'overdue' | 'due_today' | 'due_soon' | 'upcoming' | 'paused' | 'ended'

export const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export const WEEKDAY_LETTER_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

export type RecurringSchedule = {
  freq: RecurringFreq
  intervalUnit: RecurringIntervalUnit
  intervalCount: number
  /** 0 = Sun .. 6 = Sat */
  byWeekday: number[] | null
  /** 1..31, or -1 for last day of month */
  byMonthday: number | null
}

function parseDay(day: DayKey) {
  const [y = 2026, m = 1, d = 1] = day.split('-').map(Number)
  return { year: y, month: m, day: d }
}

function formatDayKey(year: number, month: number, day: number): DayKey {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as DayKey
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function weekdayOfDay(day: DayKey): number {
  const { year, month, day: d } = parseDay(day)
  return new Date(Date.UTC(year, month - 1, d)).getUTCDay()
}

export function diffDays(from: DayKey, to: DayKey): number {
  const f = parseDay(from)
  const t = parseDay(to)
  const fMs = Date.UTC(f.year, f.month - 1, f.day)
  const tMs = Date.UTC(t.year, t.month - 1, t.day)
  return Math.round((tMs - fMs) / (24 * 60 * 60 * 1000))
}

export function resolveIntervalUnit(
  schedule: Pick<RecurringSchedule, 'freq' | 'intervalUnit'>,
): RecurringIntervalUnit {
  switch (schedule.freq) {
    case 'daily':
      return 'day'
    case 'weekly':
      return 'week'
    case 'monthly':
      return 'month'
    case 'yearly':
      return 'year'
    case 'custom':
      return schedule.intervalUnit
  }
}

/**
 * Computes the next Dhaka calendar due date after `currentDay`.
 * Exact mirror of `public.compute_next_due_date` in Postgres.
 */
export function computeNextDueDate(currentDay: DayKey, schedule: RecurringSchedule): DayKey {
  const unit = resolveIntervalUnit(schedule)
  const interval = Math.max(1, Math.min(365, Math.trunc(schedule.intervalCount || 1)))

  if (unit === 'day') {
    return shiftDay(currentDay, interval)
  }

  if (unit === 'week') {
    const validDays = (schedule.byWeekday ?? [])
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort((a, b) => a - b)

    if (validDays.length > 0) {
      const currDow = weekdayOfDay(currentDay)
      const nextInWeek = validDays.find((d) => d > currDow)
      if (nextInWeek !== undefined) {
        return shiftDay(currentDay, nextInWeek - currDow)
      }
      const firstDow = validDays[0]!
      return shiftDay(currentDay, -currDow + interval * 7 + firstDow)
    }
    return shiftDay(currentDay, interval * 7)
  }

  const { year, month, day } = parseDay(currentDay)

  if (unit === 'month') {
    const totalMonths = year * 12 + (month - 1) + interval
    const targetYear = Math.floor(totalMonths / 12)
    const targetMonth = (totalMonths % 12) + 1
    const last = lastDayOfMonth(targetYear, targetMonth)
    const targetDay = schedule.byMonthday === -1 ? last : Math.min(schedule.byMonthday ?? day, last)
    return formatDayKey(targetYear, targetMonth, targetDay)
  }

  // yearly
  const targetYear = year + interval
  const last = lastDayOfMonth(targetYear, month)
  return formatDayKey(targetYear, month, Math.min(day, last))
}

function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

export function formatShortDueDate(day: DayKey, todayDay: DayKey = dayKey(new Date())): string {
  const { year, month, day: d } = parseDay(day)
  const todayYear = parseDay(todayDay).year
  const label = `${SHORT_MONTHS[month - 1] ?? ''} ${d}`
  return year === todayYear ? label : `${label}, ${year}`
}

/** Crisp human-readable schedule summary, e.g. "Every month on the 1st", "Every Mon, Wed". */
export function describeRecurringSchedule(
  schedule: RecurringSchedule,
  nextDueDate?: DayKey,
): string {
  const unit = resolveIntervalUnit(schedule)
  const n = Math.max(1, Math.trunc(schedule.intervalCount || 1))

  if (unit === 'day') {
    return n === 1 ? 'Every day' : `Every ${n} days`
  }

  if (unit === 'week') {
    const validDays = Array.from(
      new Set((schedule.byWeekday ?? []).filter((d) => d >= 0 && d <= 6)),
    ).sort((a, b) => a - b)

    const prefix = n === 1 ? 'Every' : `Every ${n} weeks on`
    if (validDays.length > 0 && validDays.length < 7) {
      const names = validDays.map((d) => WEEKDAY_SHORT_LABELS[d]).join(', ')
      return `${prefix} ${names}`
    }
    return n === 1 ? 'Every week' : `Every ${n} weeks`
  }

  if (unit === 'month') {
    const prefix = n === 1 ? 'Every month' : `Every ${n} months`
    if (schedule.byMonthday === -1) {
      return n === 1 ? 'Last day of every month' : `Last day, every ${n} months`
    }
    const dayNum = schedule.byMonthday ?? (nextDueDate ? parseDay(nextDueDate).day : null)
    return dayNum ? `${prefix} on the ${ordinal(dayNum)}` : prefix
  }

  const prefix = n === 1 ? 'Every year' : `Every ${n} years`
  if (nextDueDate) {
    const { month, day } = parseDay(nextDueDate)
    return `${prefix} on ${SHORT_MONTHS[month - 1] ?? ''} ${day}`
  }
  return prefix
}

export type RecurringDueInfo = {
  state: RecurringDueState
  /** Signed days from today: negative = overdue, 0 = today, positive = future. */
  daysDelta: number
  label: string
}

/** Computes urgency state and crisp human label for a recurring rule relative to `todayDay`. */
export function recurringDueState(
  rule: {
    nextDueDate: DayKey
    remindDaysBefore: number
    pausedAt: string | null
    endsAt: DayKey | null
    remainingOccurrences: number | null
  },
  todayDay: DayKey = dayKey(new Date()),
): RecurringDueInfo {
  const daysDelta = diffDays(todayDay, rule.nextDueDate)

  const isEnded =
    (rule.remainingOccurrences !== null && rule.remainingOccurrences <= 0) ||
    (rule.endsAt !== null && rule.nextDueDate > rule.endsAt)

  if (isEnded) {
    return { state: 'ended', daysDelta, label: 'Ended' }
  }
  if (rule.pausedAt !== null) {
    return { state: 'paused', daysDelta, label: 'Paused' }
  }
  if (daysDelta < 0) {
    const overdue = -daysDelta
    return {
      state: 'overdue',
      daysDelta,
      label: overdue === 1 ? 'Overdue 1 day' : `Overdue ${overdue} days`,
    }
  }
  if (daysDelta === 0) {
    return { state: 'due_today', daysDelta, label: 'Due today' }
  }
  if (daysDelta === 1) {
    return { state: 'due_soon', daysDelta, label: 'Due tomorrow' }
  }
  if (daysDelta <= Math.max(rule.remindDaysBefore, 7)) {
    return { state: 'due_soon', daysDelta, label: `In ${daysDelta} days` }
  }
  return {
    state: 'upcoming',
    daysDelta,
    label: formatShortDueDate(rule.nextDueDate, todayDay),
  }
}

/**
 * Normalizes any recurring rule's minor-unit amount to an estimated monthly minor-unit amount
 * using integer math only (no floats, T1).
 * - daily: amount * 30 / interval
 * - weekly: amount * weekdaysPerCycle * 433 / (100 * interval)  (~4.33 weeks/month)
 * - monthly: amount / interval
 * - yearly: amount / (12 * interval)
 */
export function normalizedMonthlyMinor(amount: bigint, schedule: RecurringSchedule): bigint {
  if (amount <= 0n) return 0n
  const unit = resolveIntervalUnit(schedule)
  const interval = BigInt(Math.max(1, Math.trunc(schedule.intervalCount || 1)))

  switch (unit) {
    case 'day':
      return (amount * 30n) / interval
    case 'week': {
      const daysPerCycle = BigInt(
        Math.max(1, (schedule.byWeekday ?? []).filter((d) => d >= 0 && d <= 6).length),
      )
      return (amount * daysPerCycle * 433n) / (100n * interval)
    }
    case 'month':
      return amount / interval
    case 'year':
      return amount / (12n * interval)
  }
}

/**
 * Computes the previous Dhaka calendar due date before `currentDay` (inverse of `computeNextDueDate`).
 */
export function computePrevDueDate(currentDay: DayKey, schedule: RecurringSchedule): DayKey {
  const unit = resolveIntervalUnit(schedule)
  const interval = Math.max(1, Math.min(365, Math.trunc(schedule.intervalCount || 1)))

  if (unit === 'day') {
    return shiftDay(currentDay, -interval)
  }

  if (unit === 'week') {
    const validDays = (schedule.byWeekday ?? [])
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort((a, b) => a - b)

    if (validDays.length > 0) {
      const currDow = weekdayOfDay(currentDay)
      for (let i = validDays.length - 1; i >= 0; i--) {
        if (validDays[i]! < currDow) {
          return shiftDay(currentDay, validDays[i]! - currDow)
        }
      }
      const lastDow = validDays[validDays.length - 1]!
      return shiftDay(currentDay, -currDow - interval * 7 + lastDow)
    }
    return shiftDay(currentDay, -interval * 7)
  }

  const { year, month, day } = parseDay(currentDay)

  if (unit === 'month') {
    const totalMonths = year * 12 + (month - 1) - interval
    const targetYear = Math.floor(totalMonths / 12)
    const targetMonth = (((totalMonths % 12) + 12) % 12) + 1
    const last = lastDayOfMonth(targetYear, targetMonth)
    const targetDay = schedule.byMonthday === -1 ? last : Math.min(schedule.byMonthday ?? day, last)
    return formatDayKey(targetYear, targetMonth, targetDay)
  }

  // yearly
  const targetYear = year - interval
  const last = lastDayOfMonth(targetYear, month)
  return formatDayKey(targetYear, month, Math.min(day, last))
}

export type RecurringOccurrenceRule = RecurringSchedule & {
  nextDueDate: DayKey
  lastDueDate: DayKey | null
  pausedAt: string | null
  endsAt: DayKey | null
  remainingOccurrences: number | null
}

/**
 * Counts how many times a recurring rule occurs in `month` (Dhaka calendar).
 * Includes occurrences already posted in `month` (bounded by `lastDueDate`) and upcoming
 * occurrences up to `endsAt` / `remainingOccurrences`. Returns 0 when paused or ended.
 */
export function recurringOccurrencesInMonth(rule: RecurringOccurrenceRule, month: Month): number {
  if (rule.pausedAt !== null) return 0
  if (rule.remainingOccurrences !== null && rule.remainingOccurrences <= 0) return 0

  const monthStart = `${month}-01` as DayKey
  const monthEnd = `${month}-${String(daysInMonth(month)).padStart(2, '0')}` as DayKey

  if (rule.endsAt !== null && rule.endsAt < monthStart) return 0

  const seen = new Set<DayKey>()

  // 1. Already-posted occurrences in this month (stepping backward from nextDueDate).
  if (rule.lastDueDate !== null && rule.lastDueDate >= monthStart) {
    let cursor = rule.nextDueDate
    for (let i = 0; i < 64; i++) {
      const prev = computePrevDueDate(cursor, rule)
      if (prev === cursor || prev < monthStart) break
      if (
        prev <= monthEnd &&
        prev <= rule.lastDueDate &&
        (rule.endsAt === null || prev <= rule.endsAt)
      ) {
        seen.add(prev)
      }
      cursor = prev
    }
  }

  // 2. Upcoming occurrences from nextDueDate forward.
  let cursor = rule.nextDueDate
  let used = 0
  for (let i = 0; i < 500; i++) {
    if (cursor > monthEnd) break
    if (rule.endsAt !== null && cursor > rule.endsAt) break
    if (rule.remainingOccurrences !== null && used >= rule.remainingOccurrences) break
    if (cursor >= monthStart) {
      seen.add(cursor)
    }
    used++
    const next = computeNextDueDate(cursor, rule)
    if (next === cursor) break
    cursor = next
  }

  return seen.size
}

const DAY_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export const recurringRuleFormSchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  amount: z.string().trim().min(1, 'Enter an amount'),
  accountId: z.string().min(1, 'Pick an account'),
  categoryId: z.string().min(1, 'Pick a category'),
  note: z
    .string()
    .trim()
    .min(1, 'Add a bill name or note')
    .max(200, 'Keep it under 200 characters'),
  tags: z.array(z.string()),
  freq: z.enum(RECURRING_FREQS),
  intervalUnit: z.enum(RECURRING_INTERVAL_UNITS),
  intervalCount: z.number().int().min(1).max(365),
  byWeekday: z.array(z.number().int().min(0).max(6)),
  /** 1..31, or -1 for last day of month */
  byMonthday: z.number().int().min(-1).max(31).nullable(),
  nextDueDate: z.string().regex(DAY_KEY_RE, 'Pick a valid date'),
  mode: z.enum(RECURRING_MODES),
  remindDaysBefore: z.number().int().min(0).max(30),
  endKind: z.enum(RECURRING_END_KINDS),
  endsAt: z.string().regex(DAY_KEY_RE, 'Pick a valid end date').nullable(),
  remainingOccurrences: z.number().int().min(1).max(999).nullable(),
})

export type RecurringRuleFormInput = z.infer<typeof recurringRuleFormSchema>

export const confirmRecurringFormSchema = z.object({
  amount: z.string().trim().min(1, 'Enter an amount'),
  accountId: z.string().min(1, 'Pick an account'),
  note: z.string().trim().min(1, 'Add a note').max(200),
  occurredAt: z.date(),
})

export type ConfirmRecurringFormInput = z.infer<typeof confirmRecurringFormSchema>
