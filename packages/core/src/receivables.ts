import { z } from 'zod'

import { FIAT_CURRENCIES } from './constants'
import { dayKey, type DayKey } from './month'
import { toBase, type Rates } from './net-worth'
import { amountInputSchema } from './profile'
import { FUTURE_SKEW_MS, MAX_NOTE_LENGTH } from './transactions'

export const RECEIVABLE_STATUSES = ['pending', 'partial', 'to_disburse', 'settled'] as const
export type ReceivableStatus = (typeof RECEIVABLE_STATUSES)[number]

export type ReceivableDueState = 'overdue' | 'due_today' | 'due_soon' | 'upcoming' | 'none'

export const MAX_RECEIVABLE_TITLE_LENGTH = 160
export const MAX_RECIPIENT_NAME_LENGTH = 80
export const RECEIVABLE_DUE_SOON_DAYS = 3

export type ReceivableSummaryInput = {
  expectedAmount: bigint
  settledAt: string | null
  plannedDisbursements: readonly bigint[]
  receiptIncomes: readonly bigint[]
  receiptHolds: readonly bigint[]
  disbursementsOut: readonly bigint[]
}

export type ReceivableSummary = {
  /** Total received into accounts so far (gross = income + hold). */
  receivedGross: bigint
  /** Portion of receipts counted as your net income. */
  receivedIncome: bigint
  /** Net disbursement funds held from receipts (sum of disburse_hold, including settlement pairs). */
  heldTotal: bigint
  /** Total paid out to disbursement recipients (abs sum of disburse_out). */
  disbursedTotal: bigint
  /** Remaining expected gross inflow: max(0, expectedAmount - receivedGross). */
  remainingToReceive: bigint
  /** Planned total disbursement across items. */
  plannedDisbursement: bigint
  /** Remaining planned disbursement to pay: max(0, plannedDisbursement - disbursedTotal). */
  remainingToDisburse: bigint
  /**
   * Net disbursement balance = heldTotal - disbursedTotal.
   * > 0 means you are holding money to disburse (liability / payable in Net Worth).
   * < 0 means you pre-disbursed out of pocket before receiving (advance / receivable in Net Worth).
   */
  netDisbursementBalance: bigint
  /** Out-of-pocket pre-disbursement recoverable from future receipts. */
  preDisbursedAdvance: bigint
  /** Disbursement exceeding both held funds and recoverable pre-disbursement. */
  overDisbursedAmount: bigint
  /** Derived status of the receivable lifecycle. */
  status: ReceivableStatus
  /** True when receipt is complete (or direct income) and heldTotal !== disbursedTotal. */
  hasVariance: boolean
  /** Clamped 0..1 progress of expected amount received. */
  receiveProgress: number
  /** Clamped 0..1 progress of planned disbursement paid out. */
  disburseProgress: number
}

/**
 * Derives totals, net disbursement balance, and status for a receivable (F53, F54).
 * Pure bigint math; no floats touch money.
 */
export function summarizeReceivable(input: ReceivableSummaryInput): ReceivableSummary {
  let plannedDisbursement = 0n
  for (const amt of input.plannedDisbursements) {
    if (amt > 0n) plannedDisbursement += amt
  }

  let receivedIncome = 0n
  for (const amt of input.receiptIncomes) {
    receivedIncome += amt
  }

  let heldTotal = 0n
  for (const amt of input.receiptHolds) {
    heldTotal += amt
  }

  let disbursedTotal = 0n
  for (const amt of input.disbursementsOut) {
    disbursedTotal += amt < 0n ? -amt : amt
  }

  const receivedGross = receivedIncome + heldTotal
  const remainingToReceive =
    input.expectedAmount > receivedGross ? input.expectedAmount - receivedGross : 0n
  const remainingToDisburse =
    plannedDisbursement > disbursedTotal ? plannedDisbursement - disbursedTotal : 0n
  const netDisbursementBalance = heldTotal - disbursedTotal

  let preDisbursedAdvance = 0n
  let overDisbursedAmount = 0n
  if (netDisbursementBalance < 0n) {
    const shortfall = -netDisbursementBalance
    if (remainingToReceive > 0n) {
      const remainingPlannedHold =
        plannedDisbursement > heldTotal ? plannedDisbursement - heldTotal : 0n
      const maxRecoverable =
        remainingPlannedHold < remainingToReceive ? remainingPlannedHold : remainingToReceive
      preDisbursedAdvance = shortfall < maxRecoverable ? shortfall : maxRecoverable
    }
    overDisbursedAmount = shortfall - preDisbursedAdvance
  }

  const isFullyReceived = remainingToReceive === 0n
  const hasVariance = netDisbursementBalance !== 0n

  let status: ReceivableStatus
  if (input.settledAt !== null && !hasVariance) {
    status = 'settled'
  } else if (isFullyReceived) {
    if (remainingToDisburse === 0n && !hasVariance) {
      status = 'settled'
    } else {
      status = 'to_disburse'
    }
  } else if (receivedGross > 0n) {
    status = 'partial'
  } else {
    status = 'pending'
  }

  const receiveProgress =
    input.expectedAmount <= 0n
      ? 1
      : remainingToReceive === 0n
        ? 1
        : Math.min(1, Number((receivedGross * 1000n) / input.expectedAmount) / 1000)

  const disburseProgress =
    plannedDisbursement <= 0n
      ? 1
      : remainingToDisburse === 0n
        ? 1
        : Math.min(1, Number((disbursedTotal * 1000n) / plannedDisbursement) / 1000)

  return {
    receivedGross,
    receivedIncome,
    heldTotal,
    disbursedTotal,
    remainingToReceive,
    plannedDisbursement,
    remainingToDisburse,
    netDisbursementBalance,
    preDisbursedAdvance,
    overDisbursedAmount,
    status,
    hasVariance,
    receiveProgress,
    disburseProgress,
  }
}

/**
 * Computes the default pro-rata split `(incomePart, holdPart)` for a partial or full receipt (F53, F54).
 * Guarantees `incomePart + holdPart === receiptAmount` using exact bigint arithmetic.
 */
export function proRataReceiptSplit(params: {
  receiptAmount: bigint
  expectedAmount: bigint
  plannedDisbursement: bigint
  alreadyReceived: bigint
  alreadyHeld: bigint
}): { incomePart: bigint; holdPart: bigint } {
  const { receiptAmount, expectedAmount, plannedDisbursement, alreadyReceived, alreadyHeld } =
    params
  if (receiptAmount <= 0n) return { incomePart: 0n, holdPart: 0n }
  if (plannedDisbursement <= 0n || expectedAmount <= 0n) {
    return { incomePart: receiptAmount, holdPart: 0n }
  }

  const remainingHoldNeeded =
    plannedDisbursement > alreadyHeld ? plannedDisbursement - alreadyHeld : 0n
  if (remainingHoldNeeded === 0n) {
    return { incomePart: receiptAmount, holdPart: 0n }
  }

  const remainingExpected =
    expectedAmount > alreadyReceived ? expectedAmount - alreadyReceived : 0n
  if (remainingExpected <= 0n || receiptAmount >= remainingExpected) {
    const holdPart = remainingHoldNeeded < receiptAmount ? remainingHoldNeeded : receiptAmount
    return { incomePart: receiptAmount - holdPart, holdPart }
  }

  // Pro-rata: round half-up (receiptAmount * remainingHoldNeeded) / remainingExpected
  let holdPart =
    (receiptAmount * remainingHoldNeeded + remainingExpected / 2n) / remainingExpected
  if (holdPart > remainingHoldNeeded) holdPart = remainingHoldNeeded
  if (holdPart > receiptAmount) holdPart = receiptAmount

  return { incomePart: receiptAmount - holdPart, holdPart }
}

function diffDays(a: DayKey, b: DayKey): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const utcA = Date.UTC(ay ?? 0, (am ?? 1) - 1, ad ?? 1)
  const utcB = Date.UTC(by ?? 0, (bm ?? 1) - 1, bd ?? 1)
  return Math.round((utcB - utcA) / 86_400_000)
}

/**
 * Due state of a receivable or disbursement item relative to a Dhaka day key.
 */
export function receivableDueState(
  dueAt: string | null,
  settled: boolean,
  todayKey: DayKey = dayKey(new Date()),
): { state: ReceivableDueState; daysDelta: number | null } {
  if (!dueAt || settled) return { state: 'none', daysDelta: null }
  const dueDay = dayKey(dueAt)
  const delta = diffDays(todayKey, dueDay)
  if (delta < 0) return { state: 'overdue', daysDelta: delta }
  if (delta === 0) return { state: 'due_today', daysDelta: 0 }
  if (delta <= RECEIVABLE_DUE_SOON_DAYS) return { state: 'due_soon', daysDelta: delta }
  return { state: 'upcoming', daysDelta: delta }
}

export type ReceivableNetWorthItem = {
  asset: string
  /** heldTotal - disbursedTotal: > 0 payable, < 0 pre-disbursed advance. */
  netDisbursementBalance: bigint
  /** Recoverable pre-disbursement advance (excludes over-disbursed variance). */
  preDisbursedAdvance?: bigint
}

export type ReceivableNetWorthTotals = {
  /** BDT poisha of pre-disbursed advances (adds to receivables / Owed to you). */
  preDisbursedAdvanceBase: bigint
  /** BDT poisha of unpaid held disbursements (adds to payables / You owe). */
  unpaidDisbursementPayableBase: bigint
  missingRates: string[]
}

/**
 * Values net disbursement balances in BDT poisha at today's FX rate for Net Worth (F6, F54).
 * Pending receivables themselves are cash-based and contribute 0 until received.
 */
export function receivableNetWorthTotals(
  items: readonly ReceivableNetWorthItem[],
  rates: Rates,
): ReceivableNetWorthTotals {
  let preDisbursedAdvanceBase = 0n
  let unpaidDisbursementPayableBase = 0n
  const missing = new Set<string>()

  for (const item of items) {
    if (item.netDisbursementBalance === 0n) continue
    if (item.netDisbursementBalance > 0n) {
      const scale = item.asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
      const base = toBase(item.netDisbursementBalance, item.asset, scale, rates)
      if (base === null) {
        missing.add(item.asset)
        continue
      }
      unpaidDisbursementPayableBase += base
    } else {
      const advance = item.preDisbursedAdvance ?? -item.netDisbursementBalance
      if (advance <= 0n) continue
      const scale = item.asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
      const base = toBase(advance, item.asset, scale, rates)
      if (base === null) {
        missing.add(item.asset)
        continue
      }
      preDisbursedAdvanceBase += base
    }
  }

  return {
    preDisbursedAdvanceBase,
    unpaidDisbursementPayableBase,
    missingRates: [...missing],
  }
}

const typedAmountSchema = amountInputSchema.refine(
  (v) => v.replace(/,/g, '') !== '',
  'Enter an amount',
)

export const disbursementItemFormSchema = z.object({
  id: z.guid(),
  contactId: z.guid().nullable(),
  recipientName: z
    .string()
    .trim()
    .min(1, 'Enter a recipient name')
    .max(MAX_RECIPIENT_NAME_LENGTH, `Use at most ${MAX_RECIPIENT_NAME_LENGTH} characters`),
  plannedAmount: typedAmountSchema,
  dueAt: z.date().nullable(),
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export const receivableFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Add a title')
    .max(MAX_RECEIVABLE_TITLE_LENGTH, `Use at most ${MAX_RECEIVABLE_TITLE_LENGTH} characters`),
  contactId: z.guid().nullable(),
  payerName: z
    .string()
    .trim()
    .max(MAX_RECIPIENT_NAME_LENGTH, `Use at most ${MAX_RECIPIENT_NAME_LENGTH} characters`),
  categoryId: z.guid('Pick an income category'),
  asset: z.enum(['BDT', 'USD']),
  expectedAmount: typedAmountSchema,
  expectedAt: z.date().nullable(),
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export type ReceivableFormInput = z.input<typeof receivableFormSchema>
export type ReceivableFormValues = z.output<typeof receivableFormSchema>

export const receiptFormSchema = z.object({
  accountId: z.guid('Pick an account'),
  amount: typedAmountSchema,
  occurredAt: z
    .date()
    .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future'),
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export const disbursementPayoutFormSchema = z.object({
  accountId: z.guid('Pick an account'),
  disbursementItemId: z.guid().nullable(),
  amount: typedAmountSchema,
  fee: amountInputSchema,
  occurredAt: z
    .date()
    .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future'),
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})
