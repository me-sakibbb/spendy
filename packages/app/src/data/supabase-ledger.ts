import type { EntryKind, TransactionKind } from '@spendy/core'
import type { SpendyClient } from '@spendy/supabase'

import {
  TRANSACTION_PAGE_SIZE,
  type Category,
  type LedgerRepository,
  type LedgerTransaction,
  type Tag,
} from './ledger'

// Money columns are cast to text so bigint never passes through a JS number (T1).
const TRANSACTION_COLUMNS = `
  id, kind, account_id, asset, amount::text, base_amount::text, rate_to_base::text, category_id,
  occurred_at, note, source, updated_at, deleted_at,
  tags:transaction_tags(deleted_at, tag:tags(id, name, deleted_at))
`

function toTags(value: unknown): Tag[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (t): t is Tag =>
      typeof t === 'object' && t !== null && typeof t.id === 'string' && typeof t.name === 'string',
  )
}

type ListRow = {
  id: string
  kind: string
  account_id: string
  asset: string
  amount: string
  base_amount: string
  rate_to_base: string | null
  category_id: string | null
  occurred_at: string
  note: string | null
  source: string
  updated_at: string
}

function toTransaction(row: ListRow, tags: Tag[], deleted: boolean): LedgerTransaction {
  return {
    id: row.id,
    kind: row.kind as TransactionKind,
    accountId: row.account_id,
    asset: row.asset,
    amount: BigInt(row.amount),
    baseAmount: BigInt(row.base_amount),
    rateToBase: row.rate_to_base,
    categoryId: row.category_id,
    occurredAt: row.occurred_at,
    note: row.note,
    source: row.source,
    updatedAt: row.updated_at,
    deleted,
    tags,
  }
}

/** Escapes LIKE wildcards so a typed prefix matches literally. */
function likePrefix(query: string) {
  return `${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** The web (online) ledger: PostgREST reads and the ledger RPCs (system-design 4.4). */
export function createSupabaseLedger(supabase: SpendyClient): LedgerRepository {
  return {
    async listTransactions(filter, cursor) {
      // Nullable args aren't modelled by the generated types; undefined leaves the SQL default.
      const { data, error } = await supabase.rpc('list_transactions', {
        p_start: filter.start,
        p_end: filter.end,
        p_kinds: filter.kinds?.length ? filter.kinds : undefined,
        p_category_ids: filter.categoryIds?.length ? filter.categoryIds : undefined,
        p_account_ids: filter.accountIds?.length ? filter.accountIds : undefined,
        p_tag_ids: filter.tagIds?.length ? filter.tagIds : undefined,
        p_min_base: filter.minBase?.toString(),
        p_max_base: filter.maxBase?.toString(),
        p_search: filter.search || undefined,
        p_cursor_at: cursor?.occurredAt,
        p_cursor_id: cursor?.id,
        p_limit: TRANSACTION_PAGE_SIZE,
      })
      if (error) throw error
      const items = data.map((row) => toTransaction(row, toTags(row.tags), false))
      const last = items.at(-1)
      return {
        items,
        next:
          items.length === TRANSACTION_PAGE_SIZE && last
            ? { occurredAt: last.occurredAt, id: last.id }
            : null,
      }
    },

    async getTransaction(id) {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const tags = data.tags
        .filter((t) => !t.deleted_at && !t.tag.deleted_at)
        .map((t) => ({ id: t.tag.id, name: t.tag.name }))
        .sort((a, b) => a.name.localeCompare(b.name))
      return toTransaction(data, tags, Boolean(data.deleted_at))
    },

    async saveTransaction(draft) {
      const { data, error } = await supabase.rpc('upsert_transaction', {
        p_id: draft.id,
        p_kind: draft.kind,
        p_account_id: draft.accountId,
        p_amount: draft.amount.toString(),
        p_category_id: draft.categoryId,
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_tags: draft.tags,
        p_updated_at: draft.updatedAt,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_source: draft.source,
      })
      if (error) throw error
      return data
    },

    async deleteTransaction(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_transaction', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreTransaction(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_transaction', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listCategories() {
      const { data, error } = await supabase
        .from('categories')
        .select('id, parent_id, kind, name, icon, color, sort_order, archived_at, system_key')
        .is('deleted_at', null)
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data.map((row): Category => ({
        id: row.id,
        parentId: row.parent_id,
        kind: row.kind as EntryKind,
        name: row.name,
        icon: row.icon,
        color: row.color,
        sortOrder: row.sort_order,
        archived: Boolean(row.archived_at),
        systemKey: row.system_key,
      }))
    },

    async createCategory(draft) {
      const { error } = await supabase.rpc('create_category', {
        p_id: draft.id,
        p_kind: draft.kind,
        // Null for top level; the generated type doesn't model the SQL null.
        p_parent_id: draft.parentId as string,
        p_name: draft.name,
        p_icon: draft.icon,
        p_color: draft.color,
      })
      if (error) throw error
    },

    async updateCategory(id, changes) {
      const { error } = await supabase.rpc('update_category', {
        p_id: id,
        p_name: changes.name,
        p_icon: changes.icon,
        p_color: changes.color,
      })
      if (error) throw error
    },

    async setCategoryArchived(id, archived) {
      const { error } = await supabase.rpc('set_category_archived', {
        p_id: id,
        p_archived: archived,
      })
      if (error) throw error
    },

    async reorderCategories(ids) {
      const { error } = await supabase.rpc('reorder_categories', { p_ids: ids })
      if (error) throw error
    },

    async searchTags(query, limit) {
      let request = supabase.from('tags').select('id, name').is('deleted_at', null)
      const trimmed = query.trim()
      if (trimmed) request = request.ilike('name', likePrefix(trimmed))
      const { data, error } = await request.order('name').limit(limit)
      if (error) throw error
      return data
    },

    async quickAddDefaults() {
      const { data, error } = await supabase.rpc('quick_add_defaults')
      if (error) throw error
      const recentCategoryIds: Record<EntryKind, string[]> = { expense: [], income: [] }
      let accountId: string | null = null
      for (const row of data) {
        if (row.kind === 'account') accountId = row.id
        else if (row.kind === 'expense' || row.kind === 'income') {
          recentCategoryIds[row.kind].push(row.id)
        }
      }
      return { accountId, recentCategoryIds }
    },

    async findCategoryRules(patterns) {
      if (patterns.length === 0) return []
      const { data, error } = await supabase
        .from('category_rules')
        .select('pattern, category_id, hits')
        .is('deleted_at', null)
        .in('pattern', patterns)
      if (error) throw error
      return data.map((r) => ({ pattern: r.pattern, categoryId: r.category_id, hits: r.hits }))
    },

    async learnCategoryRules(patterns, categoryId, usedAt) {
      if (patterns.length === 0) return
      const { error } = await supabase.rpc('learn_category_rules', {
        p_patterns: patterns,
        p_category_id: categoryId,
        p_used_at: usedAt,
      })
      if (error) throw error
    },
  }
}
