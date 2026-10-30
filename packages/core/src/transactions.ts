import { z } from 'zod'

import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'
import { convertMinor } from './money'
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
  'interest_income',
  'interest_expense',
] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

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

/** Ledger amounts are signed: expenses take money out of the account (system-design 4.4). */
export function signedAmount(kind: EntryKind, amount: bigint): bigint {
  const magnitude = amount < 0n ? -amount : amount
  return kind === 'expense' ? -magnitude : magnitude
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

/** Expense and income can't be dated in the future; the server allows the same 5 min skew. */
export const FUTURE_SKEW_MS = 5 * 60_000

/**
 * Quick add / edit (F8, F9). The amount is a typed decimal; it's parsed against the account's
 * asset scale on submit, like account balances.
 */
export const transactionFormSchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  amount: amountInputSchema.refine((v) => v.replaceAll(',', '') !== '', 'Enter an amount'),
  // guid, not uuid: default categories get md5-derived ids (seed_user_categories), which are
  // valid Postgres uuids but not RFC version 4/7, and z.uuid() checks the version.
  accountId: z.guid('Pick an account'),
  categoryId: z.guid('Pick a category'),
  occurredAt: z
    .date()
    .refine((d) => d.getTime() <= Date.now() + FUTURE_SKEW_MS, 'Date can’t be in the future'),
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
