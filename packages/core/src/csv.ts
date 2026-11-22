import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { formatMinorUnits } from './money'
import { currentMonth, dayKey, monthRange, shiftMonth, type Month } from './month'
import type { TransactionKind } from './transactions'

/**
 * Client-side CSV export for transactions (F30).
 * Pure TypeScript so web and Android produce identical RFC 4180 CSV with Asia/Dhaka timestamps
 * and exact decimal strings derived from bigint minor units.
 */

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000

export const EXPORT_RANGES = ['this_month', 'last_3_months', 'this_year', 'all_time'] as const
export type ExportRange = (typeof EXPORT_RANGES)[number]

export const EXPORT_RANGE_LABELS: Record<ExportRange, { title: string; description: string }> = {
  this_month: { title: 'This month', description: 'Current calendar month (Asia/Dhaka)' },
  last_3_months: { title: 'Last 3 months', description: 'This month and the two before it' },
  this_year: { title: 'This year', description: 'January 1 through December 31' },
  all_time: { title: 'All time', description: 'Every live transaction on record' },
}

export const CSV_HEADERS = [
  'date',
  'time',
  'kind',
  'account',
  'amount',
  'currency',
  'base_amount_bdt',
  'rate_to_base',
  'category',
  'peer_account',
  'note',
  'tags',
  'source',
] as const

/** One resolved transaction row ready to serialize to CSV. */
export type CsvTransactionRow = {
  occurredAt: string
  kind: TransactionKind
  accountName: string
  /** Signed minor units of `currency`. */
  amount: bigint
  currency: string
  scale: number
  /** Signed BDT poisha at transaction time. */
  baseAmount: bigint
  rateToBase: string | null
  /** Top-level name or "Parent > Child"; null when the kind has no category. */
  categoryPath: string | null
  peerAccountName: string | null
  note: string | null
  tags: readonly string[]
  source: string
}

/** `[start, end)` ISO bounds in Asia/Dhaka for an export date-range preset. */
export function exportDateRange(
  range: ExportRange,
  now: Date = new Date(),
): { start: string; end: string } {
  const cur = currentMonth(now)
  switch (range) {
    case 'this_month':
      return monthRange(cur)
    case 'last_3_months':
      return { start: monthRange(shiftMonth(cur, -2)).start, end: monthRange(cur).end }
    case 'this_year': {
      const year = cur.slice(0, 4)
      return {
        start: monthRange(`${year}-01` as Month).start,
        end: monthRange(`${year}-12` as Month).end,
      }
    }
    case 'all_time':
      return { start: '1970-01-01T00:00:00.000Z', end: '2100-01-01T00:00:00.000Z' }
  }
}

/** Descriptive filename for the downloaded or shared CSV, e.g. `spendy-this-month-2026-11-23.csv`. */
export function exportFilename(range: ExportRange, now: Date = new Date()): string {
  return `spendy-${range.replaceAll('_', '-')}-${dayKey(now)}.csv`
}

/** 24-hour Dhaka wall-clock time `HH:mm`. */
function dhakaTime24(at: string): string {
  const d = new Date(new Date(at).getTime() + DHAKA_OFFSET_MS)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/** RFC 4180 cell quoting. */
function quoteCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`
  }
  return value
}

/**
 * Neutralizes spreadsheet formula injection (CSV injection) on free-text columns while leaving
 * numeric columns (`amount`, `base_amount_bdt`) untouched so negative numbers parse cleanly.
 */
function csvText(value: string | null | undefined): string {
  if (!value) return ''
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return quoteCsv(safe)
}

/**
 * Builds an RFC 4180 CSV string with UTF-8 BOM (so Excel renders Bangla text & symbols cleanly)
 * and CRLF line endings.
 */
export function buildTransactionsCsv(rows: readonly CsvTransactionRow[]): string {
  const bdtScale = FIAT_CURRENCIES[BASE_CURRENCY].scale
  const lines: string[] = [CSV_HEADERS.join(',')]

  for (const row of rows) {
    const fields = [
      dayKey(row.occurredAt),
      dhakaTime24(row.occurredAt),
      row.kind,
      csvText(row.accountName),
      formatMinorUnits(row.amount, row.scale),
      row.currency,
      formatMinorUnits(row.baseAmount, bdtScale),
      row.rateToBase ?? '',
      csvText(row.categoryPath),
      csvText(row.peerAccountName),
      csvText(row.note),
      csvText(row.tags.join('; ')),
      row.source,
    ]
    lines.push(fields.join(','))
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`
}
