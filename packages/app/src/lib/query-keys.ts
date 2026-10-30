import type { TransactionFilter } from '../data/ledger'

/** TanStack Query keys. User-scoped keys include the user id so accounts never share cache. */
export const queryKeys = {
  profile: (userId: string | undefined) => ['profile', userId] as const,
  accounts: (userId: string | undefined) => ['accounts', userId] as const,
  assetTemplates: ['asset-templates'] as const,
  rates: ['rates'] as const,
  preferencesDraft: ['preferences-draft'] as const,
  categories: (userId: string | undefined) => ['categories', userId] as const,
  tags: (userId: string | undefined, query: string) => ['tags', userId, query] as const,
  quickAddDefaults: (userId: string | undefined) => ['quick-add-defaults', userId] as const,
  categoryRules: (userId: string | undefined, patterns: string[]) =>
    ['category-rules', userId, patterns] as const,
  /** Prefix of every transaction list and detail, for invalidation after a write. */
  transactions: (userId: string | undefined) => ['transactions', userId] as const,
  transactionList: (userId: string | undefined, filter: TransactionFilter) =>
    // bigint bounds aren't JSON-serializable, which query key hashing needs.
    [
      'transactions',
      userId,
      'list',
      { ...filter, minBase: filter.minBase?.toString(), maxBase: filter.maxBase?.toString() },
    ] as const,
  transaction: (userId: string | undefined, id: string | undefined) =>
    ['transactions', userId, 'detail', id] as const,
}
