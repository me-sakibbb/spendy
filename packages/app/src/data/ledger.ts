import type { CategoryRule, EntryKind, TransactionKind } from '@spendy/core'

/**
 * Where shared hooks read and write the ledger. Web uses the Supabase implementation
 * (supabase-ledger.ts); Android swaps in a local SQLite one once offline sync lands (F12),
 * so screens and hooks never know which store they're on.
 */

export type Category = {
  id: string
  parentId: string | null
  kind: EntryKind
  name: string
  icon: string
  color: string
  sortOrder: number
  archived: boolean
  systemKey: string | null
}

export type Tag = { id: string; name: string }

export type LedgerTransaction = {
  id: string
  kind: TransactionKind
  accountId: string
  asset: string
  /** Signed minor units of `asset`. */
  amount: bigint
  /** Signed BDT poisha at transaction time. */
  baseAmount: bigint
  rateToBase: string | null
  categoryId: string | null
  occurredAt: string
  note: string | null
  source: string
  updatedAt: string
  deleted: boolean
  tags: Tag[]
}

/** Activity filters (F9), already resolved to concrete ids and bounds. */
export type TransactionFilter = {
  /** ISO instants, `[start, end)`. */
  start: string
  end: string
  kinds?: EntryKind[]
  /** Already expanded to include subcategories. */
  categoryIds?: string[]
  accountIds?: string[]
  tagIds?: string[]
  /** BDT poisha bounds on |base_amount|. */
  minBase?: bigint
  maxBase?: bigint
  search?: string
}

export type TransactionCursor = { occurredAt: string; id: string }

export type TransactionPage = {
  items: LedgerTransaction[]
  /** Null on the last page. */
  next: TransactionCursor | null
}

/** One expense/income row as written by quick add or edit. */
export type TransactionDraft = {
  id: string
  kind: EntryKind
  accountId: string
  /** Unsigned minor units; the sign comes from `kind`. */
  amount: bigint
  categoryId: string
  occurredAt: string
  note: string
  tags: string[]
  /** BDT per major unit; null lets the server use its latest rate. */
  rateToBase: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring'
  /** Client time of this write; last write wins (system-design 6). */
  updatedAt: string
}

export type QuickAddDefaults = {
  accountId: string | null
  /** Most recently used category ids per kind, newest first. */
  recentCategoryIds: Record<EntryKind, string[]>
}

/** A new category (F14); the id comes from the client. */
export type CategoryDraft = {
  id: string
  kind: EntryKind
  /** Null for top level. A subcategory takes its parent's color (`color` is ignored). */
  parentId: string | null
  name: string
  icon: string
  color: string
}

/** Fields that can change after creation (F14). `color` is ignored for subcategories. */
export type CategoryChanges = { name: string; icon: string; color: string }

export const TRANSACTION_PAGE_SIZE = 50

export type LedgerRepository = {
  listTransactions(
    filter: TransactionFilter,
    cursor: TransactionCursor | null,
  ): Promise<TransactionPage>
  /** Null when the row doesn't exist or isn't the user's. Deleted rows are returned. */
  getTransaction(id: string): Promise<LedgerTransaction | null>
  /** False when a newer edit of the same row already exists (last write wins). */
  saveTransaction(draft: TransactionDraft): Promise<boolean>
  deleteTransaction(id: string, updatedAt: string): Promise<boolean>
  restoreTransaction(id: string, updatedAt: string): Promise<boolean>
  /** All live categories (archived included, flagged), in display order. */
  listCategories(): Promise<Category[]>
  createCategory(draft: CategoryDraft): Promise<void>
  /** A parent's new color is copied to its subcategories. */
  updateCategory(id: string, changes: CategoryChanges): Promise<void>
  /** Archiving a parent archives its subcategories; restoring it brings them back. */
  setCategoryArchived(id: string, archived: boolean): Promise<void>
  /** One sibling list (a kind's top level, or one parent's subcategories) in its new order. */
  reorderCategories(ids: string[]): Promise<void>
  /** Live tags whose name starts with `query` (all when empty), by name. */
  searchTags(query: string, limit: number): Promise<Tag[]>
  quickAddDefaults(): Promise<QuickAddDefaults>
  /** Learned auto-category rules for these note keywords only (never the whole table). */
  findCategoryRules(patterns: string[]): Promise<CategoryRule[]>
  /** Files a saved note's keywords under the category it was saved with (F15 learning). */
  learnCategoryRules(patterns: string[], categoryId: string, usedAt: string): Promise<void>
}
