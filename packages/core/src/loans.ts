import { z } from 'zod'

import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { convertMinor, convertMinorInverse } from './money'
import { dayKey, type DayKey } from './month'
import { toBase, type Rates } from './net-worth'
import { amountInputSchema } from './profile'
import { FUTURE_SKEW_MS, MAX_NOTE_LENGTH, toBaseAmount } from './transactions'

export const LOAN_DIRECTIONS = ['lent', 'borrowed'] as const
export type LoanDirection = (typeof LOAN_DIRECTIONS)[number]

export const LOAN_STATUSES = ['open', 'partial', 'settled'] as const
export type LoanStatus = (typeof LOAN_STATUSES)[number]

export const CONTACT_SOURCES = ['manual', 'phone'] as const
export type ContactSource = (typeof CONTACT_SOURCES)[number]

export const LOAN_LEDGER_KINDS = ['loan_out', 'loan_in', 'repay_in', 'repay_out'] as const
export type LoanLedgerKind = (typeof LOAN_LEDGER_KINDS)[number]

export function isLoanLedgerKind(kind: string): kind is LoanLedgerKind {
  return (LOAN_LEDGER_KINDS as readonly string[]).includes(kind)
}

export type LoanDueState = 'overdue' | 'due_today' | 'due_soon' | 'upcoming' | 'none'

export const MAX_CONTACT_NAME_LENGTH = 80
export const MAX_CONTACT_PHONE_LENGTH = 32
/** Days ahead that count as "due soon" for in-app badges (F29). */
export const DUE_SOON_DAYS = 3
/** Paying within 10% of remaining balance triggers the close/forgive loan prompt or alert. */
export const LOAN_CLOSE_THRESHOLD_PCT = 10

export type CloseLoanEvaluation = {
  shouldPromptClose: boolean
  shouldAlertForgiven: boolean
  shortfall: bigint
}

/**
 * Evaluates whether a partial repayment is close enough to full (within 10% of remaining) to
 * prompt closing a lent loan (Loan Expense write-off) or alert on a borrowed loan (Loan Income).
 */
export function evaluateCloseLoanPrompt(
  remaining: bigint,
  paymentAmount: bigint,
  direction: LoanDirection,
): CloseLoanEvaluation {
  if (remaining <= 0n || paymentAmount <= 0n || paymentAmount >= remaining) {
    return { shouldPromptClose: false, shouldAlertForgiven: false, shortfall: 0n }
  }
  const shortfall = remaining - paymentAmount
  const isClose = shortfall * 10n <= remaining
  if (!isClose) {
    return { shouldPromptClose: false, shouldAlertForgiven: false, shortfall }
  }
  return {
    shouldPromptClose: direction === 'lent',
    shouldAlertForgiven: direction === 'borrowed',
    shortfall,
  }
}

export type LoanSummary = {
  /** Sum of repayment magnitudes, in the loan's asset minor units. */
  repaid: bigint
  /** Sum of write-off / forgiven magnitudes, in the loan's asset minor units. */
  writtenOff: bigint
  /** Outstanding balance: max(0, principal - repaid - writtenOff). Overpayments cap remaining at 0. */
  remaining: bigint
  /** Excess repaid above principal: max(0, repaid - principal). */
  overpaid: bigint
  /** Clamped 0..1 progress of principal settled. */
  progress: number
  status: LoanStatus
}

/**
 * Derives a loan's repaid total, write-offs, remaining balance, overpayment and status (F28, F29).
 * Overpayment is allowed and marks the loan settled with 0 remaining (decision 2026-11-22).
 */
export function summarizeLoan(
  principal: bigint,
  repaymentAmounts: readonly bigint[],
  writeOffAmounts: readonly bigint[] = [],
): LoanSummary {
  let repaid = 0n
  for (const amt of repaymentAmounts) {
    repaid += amt < 0n ? -amt : amt
  }
  let writtenOff = 0n
  for (const amt of writeOffAmounts) {
    writtenOff += amt < 0n ? -amt : amt
  }
  const settled = repaid + writtenOff
  const remaining = principal > settled ? principal - settled : 0n
  const overpaid = repaid > principal ? repaid - principal : 0n
  const status: LoanStatus = remaining === 0n ? 'settled' : settled > 0n ? 'partial' : 'open'
  const progress =
    principal <= 0n
      ? 1
      : remaining === 0n
        ? 1
        : Math.min(1, Number((settled * 1000n) / principal) / 1000)

  return { repaid, writtenOff, remaining, overpaid, progress, status }
}

export type OpenLoanSlot = {
  id: string
  remaining: bigint
  openedAt: string
}

export type ContactRepaymentAllocation = {
  loanId: string
  amount: bigint
  settles: boolean
}

function compareLoanOldestFirst(a: OpenLoanSlot, b: OpenLoanSlot): number {
  const timeA = Date.parse(a.openedAt)
  const timeB = Date.parse(b.openedAt)
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA - timeB
  }
  const strCmp = a.openedAt.localeCompare(b.openedAt)
  if (strCmp !== 0) return strCmp
  return a.id.localeCompare(b.id)
}

/**
 * Allocates a per-contact repayment oldest-first (FIFO) across open loans in one direction
 * and currency. Any overpayment beyond the total remaining attaches to the newest loan,
 * matching decision 2026-11-22.
 */
export function allocateContactRepayment(
  loans: readonly OpenLoanSlot[],
  amount: bigint,
): ContactRepaymentAllocation[] {
  if (amount <= 0n) return []
  const open = loans.filter((l) => l.remaining > 0n).sort(compareLoanOldestFirst)
  if (open.length === 0) return []

  const allocations: ContactRepaymentAllocation[] = []
  let left = amount
  for (let i = 0; i < open.length && left > 0n; i += 1) {
    const loan = open[i]!
    const isLast = i === open.length - 1
    const applied = isLast || left < loan.remaining ? left : loan.remaining
    allocations.push({
      loanId: loan.id,
      amount: applied,
      settles: applied >= loan.remaining,
    })
    left -= applied
  }
  return allocations
}

export type CrossCurrencyRepaymentAllocation = {
  loanId: string
  /** Amount in the account's currency (unsigned minor units). */
  accountAmount: bigint
  /** Amount credited toward the loan in the loan's currency (unsigned minor units). */
  loanAmount: bigint
  settles: boolean
}

function loanAssetScale(asset: string): number {
  return asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
}

/**
 * Converts a minor-unit amount between BDT and USD using `usdBdtRate` (BDT per 1 USD).
 * Returns `amount` unchanged when `fromAsset === toAsset`, or `null` if the rate is missing/invalid.
 */
export function convertLoanAmount(
  amount: bigint,
  fromAsset: string,
  toAsset: string,
  usdBdtRate: string | null | undefined,
): bigint | null {
  if (fromAsset === toAsset) return amount
  if (!usdBdtRate) return null
  const fromScale = loanAssetScale(fromAsset)
  const toScale = loanAssetScale(toAsset)
  try {
    if (fromAsset === 'USD' && toAsset === 'BDT') {
      return convertMinor(amount, fromScale, usdBdtRate, toScale)
    }
    if (fromAsset === 'BDT' && toAsset === 'USD') {
      return convertMinorInverse(amount, fromScale, usdBdtRate, toScale)
    }
  } catch {
    return null
  }
  return null
}

/**
 * Returns the first saved `rateToBase` among a set of loans (for USD loans), falling back to `liveUsdBdt`.
 */
export function resolveLoanFxRate(
  loans: readonly { asset: string; rateToBase?: string | null }[],
  liveUsdBdt: string | null | undefined,
): string | null {
  for (const loan of loans) {
    if (loan.asset !== BASE_CURRENCY && loan.rateToBase) {
      return loan.rateToBase
    }
  }
  return liveUsdBdt ?? null
}

/**
 * Allocates an account-currency repayment oldest-first (FIFO) across open loans in `loanAsset`.
 * When `accountAsset !== loanAsset`, converts `accountAmount` to `loanAsset` via `usdBdtRate`,
 * allocates in `loanAsset`, and splits `accountAmount` proportionally across legs so the sum of
 * `accountAmount` across legs equals the input `accountAmount` with zero rounding drift.
 */
export function allocateCrossCurrencyContactRepayment(
  loans: readonly OpenLoanSlot[],
  accountAmount: bigint,
  accountAsset: string,
  loanAsset: string,
  usdBdtRate: string | null | undefined,
): CrossCurrencyRepaymentAllocation[] {
  if (accountAmount <= 0n) return []
  if (accountAsset === loanAsset) {
    return allocateContactRepayment(loans, accountAmount).map((leg) => ({
      loanId: leg.loanId,
      accountAmount: leg.amount,
      loanAmount: leg.amount,
      settles: leg.settles,
    }))
  }

  const totalLoanCredit = convertLoanAmount(accountAmount, accountAsset, loanAsset, usdBdtRate)
  if (totalLoanCredit === null || totalLoanCredit <= 0n) return []

  const plan = allocateContactRepayment(loans, totalLoanCredit)
  if (plan.length === 0) return []
  if (plan.length === 1) {
    const leg = plan[0]!
    return [
      {
        loanId: leg.loanId,
        accountAmount,
        loanAmount: leg.amount,
        settles: leg.settles,
      },
    ]
  }

  const result: CrossCurrencyRepaymentAllocation[] = []
  let allocatedAccount = 0n
  for (let i = 0; i < plan.length; i += 1) {
    const leg = plan[i]!
    const isLast = i === plan.length - 1
    let legAccountAmount = isLast
      ? accountAmount - allocatedAccount
      : (accountAmount * leg.amount) / totalLoanCredit
    const maxAllowed = accountAmount - allocatedAccount
    if (legAccountAmount > maxAllowed) legAccountAmount = maxAllowed
    if (legAccountAmount < 0n) legAccountAmount = 0n
    allocatedAccount += legAccountAmount
    result.push({
      loanId: leg.loanId,
      accountAmount: legAccountAmount,
      loanAmount: leg.amount,
      settles: leg.settles,
    })
  }
  return result
}

/**
 * Computes day difference `b - a` for two YYYY-MM-DD day keys.
 */
function diffDays(a: DayKey, b: DayKey): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const utcA = Date.UTC(ay ?? 0, (am ?? 1) - 1, ad ?? 1)
  const utcB = Date.UTC(by ?? 0, (bm ?? 1) - 1, bd ?? 1)
  return Math.round((utcB - utcA) / 86_400_000)
}

/**
 * Due state of a loan relative to a Dhaka day key (F29). Settled loans or loans without
 * a due date are always `'none'`.
 */
export function loanDueState(
  dueAt: string | null,
  status: LoanStatus,
  todayKey: DayKey = dayKey(new Date()),
): { state: LoanDueState; daysDelta: number | null } {
  if (!dueAt || status === 'settled') return { state: 'none', daysDelta: null }
  const dueDay = dayKey(dueAt)
  const delta = diffDays(todayKey, dueDay)
  if (delta < 0) return { state: 'overdue', daysDelta: delta }
  if (delta === 0) return { state: 'due_today', daysDelta: 0 }
  if (delta <= DUE_SOON_DAYS) return { state: 'due_soon', daysDelta: delta }
  return { state: 'upcoming', daysDelta: delta }
}

export type LoanValuationItem = {
  direction: LoanDirection
  asset: string
  remaining: bigint
  /** Optional saved BDT-per-unit rate on the loan's principal ledger row (F35). */
  rateToBase?: string | null
}

export type LoanNetWorthTotals = {
  /** BDT poisha owed to the user (receivables). */
  receivablesBase: bigint
  /** BDT poisha the user owes (payables). */
  payablesBase: bigint
  /** Assets whose FX rate isn't cached yet. */
  missingRates: string[]
}

/**
 * Values outstanding loans in BDT poisha, using each loan's saved `rateToBase` when set
 * and falling back to today's live FX rate for Net Worth (F6, F28, F35).
 */
export function loanNetWorthTotals(
  loans: readonly LoanValuationItem[],
  rates: Rates,
): LoanNetWorthTotals {
  let receivablesBase = 0n
  let payablesBase = 0n
  const missing = new Set<string>()

  for (const loan of loans) {
    if (loan.remaining <= 0n) continue
    const scale = loan.asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
    const base =
      loan.asset !== BASE_CURRENCY && loan.rateToBase
        ? toBaseAmount(loan.remaining, scale, loan.rateToBase)
        : toBase(loan.remaining, loan.asset, scale, rates)
    if (base === null) {
      missing.add(loan.asset)
      continue
    }
    if (loan.direction === 'lent') receivablesBase += base
    else payablesBase += base
  }

  return { receivablesBase, payablesBase, missingRates: [...missing] }
}

export type ContactLoanItem = LoanValuationItem & {
  contactId: string
  status: LoanStatus
  dueAt: string | null
}

export type ContactBalanceSummary = {
  contactId: string
  /** Positive = they owe you; negative = you owe them; 0 = settled (BDT poisha). */
  netBase: bigint
  receivablesBase: bigint
  payablesBase: bigint
  openCount: number
  totalCount: number
  /** Earliest due date among open/partial loans for this contact. */
  nextDueAt: string | null
  missingRates: string[]
}

/**
 * Per-contact running balance (F27) in BDT poisha at today's FX rate.
 */
export function summarizeContactBalances(
  contactIds: readonly string[],
  loans: readonly ContactLoanItem[],
  rates: Rates,
): Map<string, ContactBalanceSummary> {
  const byContact = new Map<string, ContactLoanItem[]>()
  for (const id of contactIds) byContact.set(id, [])
  for (const loan of loans) {
    const list = byContact.get(loan.contactId)
    if (list) list.push(loan)
    else byContact.set(loan.contactId, [loan])
  }

  const result = new Map<string, ContactBalanceSummary>()
  for (const [contactId, list] of byContact) {
    const totals = loanNetWorthTotals(list, rates)
    let openCount = 0
    let nextDueAt: string | null = null
    for (const loan of list) {
      if (loan.status !== 'settled') {
        openCount += 1
        if (loan.dueAt && (!nextDueAt || loan.dueAt < nextDueAt)) {
          nextDueAt = loan.dueAt
        }
      }
    }
    result.set(contactId, {
      contactId,
      netBase: totals.receivablesBase - totals.payablesBase,
      receivablesBase: totals.receivablesBase,
      payablesBase: totals.payablesBase,
      openCount,
      totalCount: list.length,
      nextDueAt,
      missingRates: totals.missingRates,
    })
  }
  return result
}

export type LoanReminderInput = {
  id: string
  contactId: string
  contactName: string
  direction: LoanDirection
  asset: string
  scale: number
  remaining: bigint
  dueDaysDelta: number
  dueState: LoanDueState
  dueLabel: string | null
  note: string | null
}

export type GroupedLoanReminder = {
  key: string
  contactId: string
  contactName: string
  direction: LoanDirection
  asset: string
  scale: number
  totalRemaining: bigint
  loanIds: string[]
  loanCount: number
  earliestDueDaysDelta: number
  earliestDueState: LoanDueState
  earliestDueLabel: string | null
  singleNote: string | null
}

/**
 * Groups loan reminders by person (`contactId:direction:asset`), summing remaining balances
 * and keeping the earliest due date per group. Sorted earliest-due first.
 */
export function groupLoanReminders<T extends LoanReminderInput>(
  loans: readonly T[],
): GroupedLoanReminder[] {
  const groups = new Map<string, GroupedLoanReminder>()

  for (const loan of loans) {
    const key = `${loan.contactId}:${loan.direction}:${loan.asset}`
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, {
        key,
        contactId: loan.contactId,
        contactName: loan.contactName,
        direction: loan.direction,
        asset: loan.asset,
        scale: loan.scale,
        totalRemaining: loan.remaining,
        loanIds: [loan.id],
        loanCount: 1,
        earliestDueDaysDelta: loan.dueDaysDelta,
        earliestDueState: loan.dueState,
        earliestDueLabel: loan.dueLabel,
        singleNote: loan.note,
      })
      continue
    }

    existing.totalRemaining += loan.remaining
    existing.loanIds.push(loan.id)
    existing.loanCount += 1
    existing.singleNote = null
    if (loan.dueDaysDelta < existing.earliestDueDaysDelta) {
      existing.earliestDueDaysDelta = loan.dueDaysDelta
      existing.earliestDueState = loan.dueState
      existing.earliestDueLabel = loan.dueLabel
    }
  }

  return [...groups.values()].sort((a, b) => a.earliestDueDaysDelta - b.earliestDueDaysDelta)
}

/** Strips formatting characters from a phone number for duplicate detection (F27). */
export function normalizePhone(phone: string | null | undefined): string {
  return (phone ?? '').replace(/[^0-9+]/g, '')
}

const typedAmountSchema = amountInputSchema.refine(
  (v) => v.replace(/,/g, '') !== '',
  'Enter an amount',
)

const notFutureDateSchema = z
  .date()
  .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future')

export const contactFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a name')
    .max(MAX_CONTACT_NAME_LENGTH, `Use at most ${MAX_CONTACT_NAME_LENGTH} characters`),
  phone: z
    .string()
    .trim()
    .max(MAX_CONTACT_PHONE_LENGTH, `Use at most ${MAX_CONTACT_PHONE_LENGTH} characters`),
})

export type ContactFormInput = z.input<typeof contactFormSchema>
export type ContactFormValues = z.output<typeof contactFormSchema>

export const LOAN_CURRENCIES = ['BDT', 'USD'] as const
export type LoanCurrency = (typeof LOAN_CURRENCIES)[number]

export const loanFormSchema = z.object({
  direction: z.enum(LOAN_DIRECTIONS),
  contactId: z.guid('Pick a contact'),
  /** Empty string represents "None" (pre-existing loan with no source account). */
  accountId: z.union([z.guid('Pick an account'), z.literal('')]),
  asset: z.enum(LOAN_CURRENCIES),
  amount: typedAmountSchema,
  fee: amountInputSchema,
  openedAt: notFutureDateSchema,
  dueAt: z.date().nullable(),
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export type LoanFormInput = z.input<typeof loanFormSchema>
export type LoanFormValues = z.output<typeof loanFormSchema>

export const repaymentFormSchema = z.object({
  accountId: z.guid('Pick an account'),
  amount: typedAmountSchema,
  fee: amountInputSchema,
  occurredAt: notFutureDateSchema,
  note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
})

export type RepaymentFormInput = z.input<typeof repaymentFormSchema>
export type RepaymentFormValues = z.output<typeof repaymentFormSchema>
