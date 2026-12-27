import { z } from 'zod'

import type { AccountType } from './accounts'
import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { convertMinor, parseAmount } from './money'
import { amountInputSchema } from './profile'

/** Mirrors the `kind` check on transactions (system-design 4.4). */
export const TRANSACTION_KINDS = [
  'expense',
  'income',
  'fee',
  'transfer_out',
  'transfer_in',
  'adjustment',
  'loan_out',
  'loan_in',
  'repay_in',
  'repay_out',
  'trade_out',
  'trade_in',
  'disburse_hold',
  'disburse_out',
  'interest_income',
  'interest_expense',
  'loan_writeoff_expense',
  'loan_writeoff_income',
] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

/** Pass-through ledger kinds for receivable disbursements (F54). */
export const DISBURSEMENT_LEDGER_KINDS = ['disburse_hold', 'disburse_out'] as const
export type DisbursementLedgerKind = (typeof DISBURSEMENT_LEDGER_KINDS)[number]

export function isDisbursementLedgerKind(kind: string): kind is DisbursementLedgerKind {
  return (DISBURSEMENT_LEDGER_KINDS as readonly string[]).includes(kind)
}

/** Kinds the user logs from quick add (F8); the only ones edited through upsert_transaction. */
export const ENTRY_KINDS = ['expense', 'income'] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

export const ENTRY_KIND_LABELS: Record<EntryKind, string> = {
  expense: 'Expense',
  income: 'Income',
}

export function isEntryKind(kind: string): kind is EntryKind {
  return (ENTRY_KINDS as readonly string[]).includes(kind)
}

/** Legs written together by upsert_transfer (F16, F17), sharing one `group_id`. */
export const TRANSFER_KINDS = ['transfer_out', 'transfer_in', 'fee'] as const
export type TransferKind = (typeof TRANSFER_KINDS)[number]

export function isTransferKind(kind: string): kind is TransferKind {
  return (TRANSFER_KINDS as readonly string[]).includes(kind)
}

/** Legs written together by upsert_trade (F36), sharing one `group_id`. */
export const TRADE_KINDS = ['trade_out', 'trade_in'] as const
export type TradeKind = (typeof TRADE_KINDS)[number]

export function isTradeKind(kind: string): kind is TradeKind {
  return (TRADE_KINDS as readonly string[]).includes(kind)
}

/** What the user picks in the Add screen's type control (F8, F16). */
export const ACTIVITY_KINDS = ['expense', 'income', 'transfer'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  ...ENTRY_KIND_LABELS,
  transfer: 'Transfer',
}

/** Type filter options on the Activity Filters screen (includes Crypto trades, F36). */
export const ACTIVITY_FILTER_KINDS = ['expense', 'income', 'transfer', 'trade'] as const
export type ActivityFilterKind = (typeof ACTIVITY_FILTER_KINDS)[number]

export const ACTIVITY_FILTER_KIND_LABELS: Record<ActivityFilterKind, string> = {
  ...ACTIVITY_KIND_LABELS,
  trade: 'Trade',
}

/**
 * Ledger kinds behind each Activity type filter. Fees are spending (system-design 4.4), so
 * they show under Expense.
 */
export const ACTIVITY_KIND_LEDGER_KINDS: Record<ActivityFilterKind, readonly TransactionKind[]> = {
  expense: ['expense', 'fee'],
  income: ['income'],
  transfer: ['transfer_out', 'transfer_in'],
  trade: ['trade_out', 'trade_in'],
}

/** Ledger amounts are signed: expenses take money out of the account (system-design 4.4). */
export function signedAmount(kind: EntryKind, amount: bigint): bigint {
  const magnitude = amount < 0n ? -amount : amount
  return kind === 'expense' ? -magnitude : magnitude
}

/** Outgoing non-cash entries (expenses, loans lent, repayments paid) can carry a fee. */
export function canHaveTransactionFee(
  accountType: AccountType | null | undefined,
  isOutgoing: boolean,
): boolean {
  return isOutgoing && Boolean(accountType) && accountType !== 'cash'
}

/** Parses an optional fee input: empty or "0" is 0n; null when invalid or decimals exceed `scale`. */
export function parseOptionalFee(input: string, scale: number): bigint | null {
  const cleaned = input.trim().replace(/,/g, '')
  if (cleaned === '') return 0n
  return parseAmount(cleaned, scale)
}

/**
 * BDT poisha for minor units at `scale`, using `rate` (BDT per major unit, decimal string).
 * BDT amounts (rate null) are already in base. Matches the server's `to_base_at` rounding.
 */
export function toBaseAmount(amount: bigint, scale: number, rate: string | null): bigint {
  if (rate === null) return amount
  return convertMinor(amount, scale, rate, FIAT_CURRENCIES[BASE_CURRENCY].scale)
}

export const MAX_TAGS = 10
export const MAX_TAG_LENGTH = 30
export const MAX_NOTE_LENGTH = 500

/** Trims, collapses inner spaces and drops case-insensitive duplicates (first spelling wins). */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = raw.trim().replace(/\s+/g, ' ')
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    result.push(tag)
  }
  return result
}

/** Ledger entries can't be dated in the future; the server allows the same 5 min skew. */
export const FUTURE_SKEW_MS = 5 * 60_000

const occurredAtSchema = z
  .date()
  .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future')

const typedAmountSchema = amountInputSchema.refine(
  (v) => v.replace(/,/g, '') !== '',
  'Enter an amount',
)

/**
 * Quick add / edit (F8, F9). The amount is a typed decimal; it's parsed against the account's
 * asset scale on submit, like account balances.
 */
export const transactionFormSchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  amount: typedAmountSchema,
  fee: amountInputSchema,
  // guid, not uuid: default categories get md5-derived ids (seed_user_categories), which are
  // valid Postgres uuids but not RFC version 4/7, and z.uuid() checks the version.
  accountId: z.guid('Pick an account'),
  asset: z.string().optional(),
  categoryId: z.guid('Pick a category'),
  occurredAt: occurredAtSchema,
  note: z
    .string()
    .trim()
    .min(1, 'Add a note')
    .max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
  tags: z
    .array(z.string())
    .transform(normalizeTags)
    .refine((tags) => tags.length <= MAX_TAGS, `Use at most ${MAX_TAGS} tags`)
    .refine(
      (tags) => tags.every((t) => t.length <= MAX_TAG_LENGTH),
      `Tags can be at most ${MAX_TAG_LENGTH} characters`,
    ),
})

export type TransactionFormInput = z.input<typeof transactionFormSchema>
export type TransactionFormValues = z.output<typeof transactionFormSchema>

/**
 * Transfer add / edit (F16, F17). Amounts are typed decimals parsed against each account's scale
 * on submit. `receivedAmount` only matters when the accounts' assets differ; `fee` is in the
 * From account's asset and may be empty (no fee). The note is optional.
 */
export const transferFormSchema = z
  .object({
    fromAccountId: z.guid('Pick an account'),
    fromAsset: z.string().optional(),
    toAccountId: z.guid('Pick an account'),
    toAsset: z.string().optional(),
    amount: typedAmountSchema,
    receivedAmount: amountInputSchema,
    fee: amountInputSchema,
    occurredAt: occurredAtSchema,
    note: z.string().trim().max(MAX_NOTE_LENGTH, `Use at most ${MAX_NOTE_LENGTH} characters`),
  })
  .refine((v) => v.fromAccountId !== v.toAccountId, {
    path: ['toAccountId'],
    message: 'Pick a different account',
  })

export type TransferFormInput = z.input<typeof transferFormSchema>
export type TransferFormValues = z.output<typeof transferFormSchema>
