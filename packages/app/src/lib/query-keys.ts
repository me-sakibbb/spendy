import type { AccountType, DayKey, EntryKind, Month } from '@spendy/core'

import type { TransactionFilter } from '../data/ledger'

/** TanStack Query keys. User-scoped keys include the user id so accounts never share cache. */
export const queryKeys = {
  profile: (userId: string | undefined) => ['profile', userId] as const,
  isAdmin: (accessToken: string | undefined) => ['auth', 'is-admin', accessToken] as const,
  accounts: (userId: string | undefined) => ['accounts', userId] as const,
  assets: ['assets'] as const,
  assetTemplates: ['asset-templates'] as const,
  feePresets: ['fee-presets'] as const,
  rates: ['rates'] as const,
  binanceCoins: ['markets', 'binance'] as const,
  stockSearch: (market: string, query: string) => ['markets', 'stocks', market, query] as const,
  preferencesDraft: ['preferences-draft'] as const,
  /** Device-only Home setting (hide amounts), per device not per user. */
  hideAmounts: ['device', 'hideAmounts'] as const,
  /** Device-only cached phone contacts (Android only, F27). */
  phoneContacts: ['device', 'phoneContacts'] as const,
  categories: (userId: string | undefined) => ['categories', userId] as const,
  tags: (userId: string | undefined, query: string) => ['tags', userId, query] as const,
  quickAddDefaults: (userId: string | undefined) => ['quick-add-defaults', userId] as const,
  categoryRecentAccounts: (userId: string | undefined) =>
    ['category-recent-accounts', userId] as const,
  noteAccountHistory: (userId: string | undefined) => ['note-account-history', userId] as const,
  transferPairs: (userId: string | undefined) => ['transfer-pairs', userId] as const,
  aiCategoryAll: (userId: string | undefined) => ['ai-category', userId] as const,
  aiCategory: (userId: string | undefined, kind: EntryKind, note: string) =>
    ['ai-category', userId, kind, note] as const,
  aiAccountLiquidity: (
    userId: string | undefined,
    type: AccountType,
    name: string,
    asset: string,
  ) => ['ai-account-liquidity', userId, type, name, asset] as const,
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
  groupFee: (userId: string | undefined, groupId: string | undefined) =>
    ['transactions', userId, 'group-fee', groupId] as const,
  transfer: (userId: string | undefined, groupId: string | undefined) =>
    ['transactions', userId, 'transfer', groupId] as const,
  trade: (userId: string | undefined, groupId: string | undefined) =>
    ['transactions', userId, 'trade', groupId] as const,
  /** Prefix of every budget, spending total and rollover query (F18-F22). */
  budgetsAll: (userId: string | undefined) => ['budgets', userId] as const,
  budgets: (userId: string | undefined, month: Month) =>
    ['budgets', userId, 'month', month] as const,
  budgetItems: (userId: string | undefined, month: Month) =>
    ['budgets', userId, 'items', month] as const,
  spending: (userId: string | undefined, from: Month, to: Month) =>
    ['budgets', userId, 'spending', from, to] as const,
  daySpending: (userId: string | undefined, day: DayKey) =>
    ['budgets', userId, 'day', day] as const,
  daySpendingRange: (userId: string | undefined, from: DayKey, to: DayKey) =>
    ['budgets', userId, 'days', from, to] as const,
  rollovers: (userId: string | undefined, fromMonth: Month) =>
    ['budgets', userId, 'rollovers', fromMonth] as const,
  /** Report aggregates (F23-F26), under the budgets prefix so ledger writes refresh them. */
  monthTotals: (userId: string | undefined, from: Month, to: Month) =>
    ['budgets', userId, 'month-totals', from, to] as const,
  dayTotals: (userId: string | undefined, from: DayKey, to: DayKey) =>
    ['budgets', userId, 'day-totals', from, to] as const,
  netWorthSnapshots: (userId: string | undefined, from: DayKey, to: DayKey) =>
    ['budgets', userId, 'net-worth-snapshots', from, to] as const,
  /** `version` changes with the month's numbers, so a new insight is asked for after writes. */
  reportInsight: (userId: string | undefined, month: Month, version: string) =>
    ['report-insight', userId, month, version] as const,
  /** Contacts and loans (F27-F29). */
  contacts: (userId: string | undefined) => ['contacts', userId] as const,
  loans: (userId: string | undefined) => ['loans', userId] as const,
  loan: (userId: string | undefined, id: string | undefined) =>
    ['loans', userId, 'detail', id] as const,
  /** Receivables & disbursements (F53-F54) and Split expenses (F55). */
  receivables: (userId: string | undefined) => ['receivables', userId] as const,
  receivable: (userId: string | undefined, id: string | undefined) =>
    ['receivables', userId, 'detail', id] as const,
  splitExpenses: (userId: string | undefined) => ['split-expenses', userId] as const,
  splitExpense: (userId: string | undefined, id: string | undefined) =>
    ['split-expenses', userId, 'detail', id] as const,
  /** Recurring bills & income (F10). */
  recurringRules: (userId: string | undefined) => ['recurring-rules', userId] as const,
  /** Transactional SMS & app notification reading (F51). */
  smsSenders: (userId: string | undefined) => ['sms-senders', userId] as const,
  notificationApps: (userId: string | undefined) => ['notification-apps', userId] as const,
  smsImportsPending: (userId: string | undefined) => ['sms-imports', userId, 'pending'] as const,
  /** App & device connectors (F56). */
  connectors: (userId: string | undefined) => ['connectors', userId] as const,
  /** Per-user AI settings (e.g. Google Gemini API key). */
  aiSettings: (userId: string | undefined) => ['ai-settings', userId] as const,
}
