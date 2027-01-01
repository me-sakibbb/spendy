import {
  chunkSmsHashes,
  feePresetRuleSchema,
  monthDate,
  monthOfDate,
  type CategorySpending,
  type CategoryTotal,
  type ConnectorProvider,
  type ContactSource,
  type DayKey,
  type DayTotal,
  type EntryKind,
  type FeePreset,
  type FiatCurrency,
  type LoanDirection,
  type Month,
  type NoteAccountHistoryEntry,
  type RecurringFreq,
  type RecurringIntervalUnit,
  type RecurringMode,
  type SmsAiConfidence,
  type SmsImportKind,
  type SmsImportSourceType,
  type SmsImportStatus,
  type SmsParseMethod,
  type SmsTransferDirection,
  type TransactionKind,
  type TransferPairEntry,
} from '@spendy/core'
import type { SpendyClient } from '@spendy/supabase'

import {
  TRANSACTION_PAGE_SIZE,
  type BudgetItem,
  type BudgetItemSource,
  type BudgetSource,
  type Category,
  type Connector,
  type ConnectorConfig,
  type Contact,
  type DisbursementItem,
  type DisbursementPayout,
  type LedgerRepository,
  type LedgerTransaction,
  type Loan,
  type LoanRepayment,
  type LoanWriteOff,
  type Receivable,
  type ReceivableReceipt,
  type RecurringRule,
  type SplitExpense,
  type Tag,
  type TransferPeer,
} from './ledger'

// Money columns are cast to text so bigint never passes through a JS number (T1).
const TRANSACTION_COLUMNS = `
  id, kind, account_id, asset, amount::text, base_amount::text, rate_to_base::text,
  realized_pnl_base::text, category_id, occurred_at, note, source, updated_at, deleted_at,
  group_id, loan_id, recurring_rule_id, receivable_id, disbursement_item_id, split_expense_id,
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
  realized_pnl_base: string | null
  category_id: string | null
  occurred_at: string
  note: string | null
  source: string
  updated_at: string
  group_id: string | null
  group_kind?: string | null
  loan_id: string | null
  recurring_rule_id?: string | null
  receivable_id?: string | null
  disbursement_item_id?: string | null
  split_expense_id?: string | null
}

type DetailRow = ListRow & {
  deleted_at: string | null
  tags: {
    deleted_at: string | null
    tag: { id: string; name: string; deleted_at: string | null }
  }[]
}

function toTransaction(
  row: ListRow,
  tags: Tag[],
  deleted: boolean,
  peer: TransferPeer | null = null,
): LedgerTransaction {
  return {
    id: row.id,
    kind: row.kind as TransactionKind,
    accountId: row.account_id,
    asset: row.asset,
    amount: BigInt(row.amount),
    baseAmount: BigInt(row.base_amount),
    rateToBase: row.rate_to_base,
    realizedPnlBase: row.realized_pnl_base !== null ? BigInt(row.realized_pnl_base) : null,
    categoryId: row.category_id,
    occurredAt: row.occurred_at,
    note: row.note,
    source: row.source,
    updatedAt: row.updated_at,
    deleted,
    tags,
    groupId: row.group_id,
    groupKind: (row.group_kind as TransactionKind | null) ?? null,
    loanId: row.loan_id,
    recurringRuleId: row.recurring_rule_id ?? null,
    receivableId: row.receivable_id ?? null,
    disbursementItemId: row.disbursement_item_id ?? null,
    splitExpenseId: row.split_expense_id ?? null,
    peer,
  }
}

function fromDetailRow(row: DetailRow): LedgerTransaction {
  const tags = row.tags
    .filter((t) => !t.deleted_at && !t.tag.deleted_at)
    .map((t) => ({ id: t.tag.id, name: t.tag.name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return toTransaction(row, tags, Boolean(row.deleted_at))
}

/** Kinds that count as spending against budgets (system-design 4.4). */
const SPENDING_KINDS = ['expense', 'fee']

/** Kinds that count in spending/income reports (4.4); the aggregates hold only these. */
const REPORT_KINDS = ['expense', 'fee', 'income']

/** PostgREST returns at most this many rows per request; aggregates are read in pages of it. */
const MAX_ROWS = 1000

/** Escapes LIKE wildcards so a typed prefix matches literally. */
function likePrefix(query: string) {
  return `${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** The web (online) ledger: PostgREST reads and the ledger RPCs (system-design 4.4). */
export function createSupabaseLedger(supabase: SpendyClient): LedgerRepository {
  /** Monthly aggregate rows (one per month, category and kind), every page. Signed totals. */
  async function monthRows(from: Month, to: Month, kinds: readonly string[]) {
    const rows: { month: Month; categoryId: string; kind: string; totalBase: bigint }[] = []
    for (let offset = 0; ; offset += MAX_ROWS) {
      const { data, error } = await supabase
        .from('monthly_totals')
        .select('month, category_id, kind, total_base::text')
        .gte('month', monthDate(from))
        .lte('month', monthDate(to))
        .in('kind', kinds)
        .order('month')
        .order('category_id')
        .order('kind')
        .range(offset, offset + MAX_ROWS - 1)
      if (error) throw error
      for (const row of data) {
        rows.push({
          month: monthOfDate(row.month),
          categoryId: row.category_id,
          kind: row.kind,
          totalBase: BigInt(row.total_base),
        })
      }
      if (data.length < MAX_ROWS) return rows
    }
  }

  /** Daily aggregate rows (one per day, category and kind), every page. Signed totals. */
  async function dayRows(from: DayKey, to: DayKey, kinds: readonly string[]) {
    const rows: { day: DayKey; categoryId: string; kind: string; totalBase: bigint }[] = []
    for (let offset = 0; ; offset += MAX_ROWS) {
      const { data, error } = await supabase
        .from('daily_totals')
        .select('day, category_id, kind, total_base::text')
        .gte('day', from)
        .lte('day', to)
        .in('kind', kinds)
        .order('day')
        .order('category_id')
        .order('kind')
        .range(offset, offset + MAX_ROWS - 1)
      if (error) throw error
      for (const row of data) {
        rows.push({
          day: row.day as DayKey,
          categoryId: row.category_id,
          kind: row.kind,
          totalBase: BigInt(row.total_base),
        })
      }
      if (data.length < MAX_ROWS) return rows
    }
  }

  return {
    async listTransactions(filter, cursor, limit = TRANSACTION_PAGE_SIZE) {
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
        p_limit: limit,
      })
      if (error) throw error
      const items = data.map((row) =>
        toTransaction(
          row,
          toTags(row.tags),
          false,
          row.peer_account_id && row.peer_asset && row.peer_amount
            ? {
                accountId: row.peer_account_id,
                asset: row.peer_asset,
                amount: BigInt(row.peer_amount),
              }
            : null,
        ),
      )
      const last = items.at(-1)
      return {
        items,
        next: items.length === limit && last ? { occurredAt: last.occurredAt, id: last.id } : null,
      }
    },

    async getTransaction(id) {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return data ? fromDetailRow(data) : null
    },

    async getGroupFee(groupId) {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('group_id', groupId)
        .eq('kind', 'fee')
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw error
      return data ? fromDetailRow(data) : null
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
        p_fee_amount: (draft.fee ?? 0n).toString(),
        p_fee_id: draft.feeId,
        p_asset: draft.asset ?? undefined,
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

    async getTransfer(groupId) {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('group_id', groupId)
        .in('kind', ['transfer_out', 'transfer_in', 'fee'])
      if (error) throw error
      const legs = data.map(fromDetailRow)
      const out = legs.find((l) => l.kind === 'transfer_out')
      const inLeg = legs.find((l) => l.kind === 'transfer_in')
      if (!out || !inLeg) return null
      return {
        groupId,
        out,
        in: inLeg,
        fee: legs.find((l) => l.kind === 'fee' && !l.deleted) ?? null,
      }
    },

    async saveTransfer(draft) {
      const { data, error } = await supabase.rpc('upsert_transfer', {
        p_group_id: draft.groupId,
        p_out_id: draft.outId,
        p_in_id: draft.inId,
        p_fee_id: draft.feeId,
        p_from_account_id: draft.fromAccountId,
        p_to_account_id: draft.toAccountId,
        p_amount: draft.amount.toString(),
        p_received_amount: draft.receivedAmount.toString(),
        p_fee_amount: draft.fee.toString(),
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_updated_at: draft.updatedAt,
        p_fee_note: draft.feeNote ?? undefined,
        p_from_rate: draft.fromRate ?? undefined,
        p_to_rate: draft.toRate ?? undefined,
        p_source: draft.source,
        p_from_asset: draft.fromAsset ?? undefined,
        p_to_asset: draft.toAsset ?? undefined,
      })
      if (error) throw error
      return data
    },

    async deleteTransfer(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('delete_transfer', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreTransfer(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('restore_transfer', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async getTrade(groupId) {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('group_id', groupId)
        .in('kind', ['trade_out', 'trade_in', 'fee'])
      if (error) throw error
      const legs = data.map(fromDetailRow)
      const out = legs.find((l) => l.kind === 'trade_out')
      const inLeg = legs.find((l) => l.kind === 'trade_in')
      if (!out || !inLeg) return null
      return {
        groupId,
        out,
        in: inLeg,
        fee: legs.find((l) => l.kind === 'fee' && !l.deleted) ?? null,
      }
    },

    async saveTrade(draft) {
      const { data, error } = await supabase.rpc('upsert_trade', {
        p_group_id: draft.groupId,
        p_out_id: draft.outId,
        p_in_id: draft.inId,
        p_fee_id: draft.feeId,
        p_from_account_id: draft.fromAccountId,
        p_from_asset: draft.fromAsset,
        p_to_account_id: draft.toAccountId,
        p_to_asset: draft.toAsset,
        p_amount: draft.amount.toString(),
        p_received_amount: draft.receivedAmount.toString(),
        p_fee_amount: draft.fee.toString(),
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_updated_at: draft.updatedAt,
        p_from_rate: draft.fromRate ?? undefined,
        p_to_rate: draft.toRate ?? undefined,
        p_source: draft.source,
      })
      if (error) throw error
      return data
    },

    async deleteTrade(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('delete_trade', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreTrade(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('restore_trade', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listFeePresets() {
      const { data, error } = await supabase
        .from('fee_presets')
        .select('id, template_id, name, kind, params, asset')
        .eq('active', true)
        .order('sort_order')
        .order('name')
      if (error) throw error
      // Rows the client can't read (a future kind, bad params) are skipped, never guessed at.
      return data.flatMap((row): FeePreset[] => {
        const rule = feePresetRuleSchema.safeParse({ kind: row.kind, params: row.params })
        if (!rule.success) return []
        return [
          {
            ...rule.data,
            id: row.id,
            templateId: row.template_id,
            name: row.name,
            asset: row.asset,
          },
        ]
      })
    },

    async listCategories() {
      const { data, error } = await supabase
        .from('categories')
        .select(
          'id, parent_id, kind, name, icon, color, sort_order, archived_at, system_key, default_account_id',
        )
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
        defaultAccountId: row.default_account_id,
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

    async moveCategoryParent(id, parentId) {
      const { error } = await supabase.rpc('move_category_parent', {
        p_id: id,
        p_parent_id: parentId as string,
      })
      if (error) throw error
    },

    async setCategoryDefaultAccount(categoryId, accountId) {
      const { error } = await supabase.rpc('set_category_default_account', {
        p_category_id: categoryId,
        // Null clears the mapping; the generated type doesn't model the SQL null.
        p_account_id: accountId as string,
      })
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

    async listCategoryRecentAccounts() {
      const { data, error } = await supabase.rpc('category_recent_accounts')
      if (error) throw error
      return data.map((row) => ({
        categoryId: row.category_id,
        accountId: row.account_id,
        usedAt: row.used_at,
      }))
    },

    async listNoteAccountHistory(limit = 500) {
      const { data, error } = await supabase
        .from('transactions')
        .select('note, account_id, asset, kind, occurred_at')
        .in('kind', ['expense', 'income'])
        .is('deleted_at', null)
        .not('note', 'is', null)
        .order('occurred_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit)
      if (error) throw error
      const out: NoteAccountHistoryEntry[] = []
      for (const row of data) {
        const note = row.note?.trim()
        if (!note) continue
        if (row.kind !== 'expense' && row.kind !== 'income') continue
        out.push({
          note,
          accountId: row.account_id,
          asset: row.asset,
          kind: row.kind,
          occurredAt: row.occurred_at,
        })
      }
      return out
    },

    async listTransferPairs(limit = 500) {
      const { data, error } = await supabase
        .from('transactions')
        .select('group_id, kind, account_id, asset, amount::text, occurred_at')
        .in('kind', ['transfer_out', 'transfer_in'])
        .is('deleted_at', null)
        .not('group_id', 'is', null)
        .order('occurred_at', { ascending: false })
        .limit(limit * 2)
      if (error) throw error

      const byGroup = new Map<
        string,
        {
          out?: { accountId: string; asset: string; amount: bigint; occurredAt: string }
          in?: { accountId: string; asset: string; occurredAt: string }
        }
      >()
      for (const row of data) {
        if (!row.group_id) continue
        const pair = byGroup.get(row.group_id) ?? {}
        if (row.kind === 'transfer_out') {
          const raw = BigInt(row.amount)
          pair.out = {
            accountId: row.account_id,
            asset: row.asset,
            amount: raw < 0n ? -raw : raw,
            occurredAt: row.occurred_at,
          }
        } else if (row.kind === 'transfer_in') {
          pair.in = {
            accountId: row.account_id,
            asset: row.asset,
            occurredAt: row.occurred_at,
          }
        }
        byGroup.set(row.group_id, pair)
      }

      const out: TransferPairEntry[] = []
      for (const pair of byGroup.values()) {
        if (!pair.out || !pair.in) continue
        out.push({
          fromAccountId: pair.out.accountId,
          fromAsset: pair.out.asset,
          toAccountId: pair.in.accountId,
          toAsset: pair.in.asset,
          amount: pair.out.amount,
          occurredAt: pair.out.occurredAt,
        })
      }
      return out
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

    async listBudgets(month) {
      const { data, error } = await supabase
        .from('budgets')
        .select(
          'id, month, category_id, amount_base::text, rollover_base::text, source, updated_at',
        )
        .eq('month', monthDate(month))
        .is('deleted_at', null)
      if (error) throw error
      return data.map((row) => ({
        id: row.id,
        month: monthOfDate(row.month),
        categoryId: row.category_id,
        amountBase: BigInt(row.amount_base),
        rolloverBase: BigInt(row.rollover_base),
        source: row.source as BudgetSource,
        updatedAt: row.updated_at,
      }))
    },

    async saveBudgets(month, drafts, updatedAt) {
      const { error } = await supabase.rpc('upsert_budgets', {
        p_month: monthDate(month),
        p_items: drafts.map((d) => ({
          id: d.id,
          category_id: d.categoryId,
          amount: d.amountBase.toString(),
          source: d.source,
        })),
        p_updated_at: updatedAt,
      })
      if (error) throw error
    },

    async deleteBudget(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_budget', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listBudgetItems(month) {
      const { data, error } = await supabase
        .from('budget_items')
        .select(
          'id, month, kind, category_id, amount_base::text, note, source, recurring_rule_id, occurrence_count, updated_at, deleted_at',
        )
        .eq('month', monthDate(month))
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
      if (error) throw error
      const items: BudgetItem[] = []
      const syncedSet = new Set<string>()
      for (const row of data) {
        if (row.recurring_rule_id) syncedSet.add(row.recurring_rule_id)
        if (row.deleted_at !== null) continue
        items.push({
          id: row.id,
          month: monthOfDate(row.month),
          kind: row.kind as BudgetItem['kind'],
          categoryId: row.category_id,
          amountBase: BigInt(row.amount_base),
          note: row.note,
          source: row.source as BudgetItemSource,
          recurringRuleId: row.recurring_rule_id,
          occurrenceCount: row.occurrence_count,
          updatedAt: row.updated_at,
        })
      }
      return { items, syncedRecurringRuleIds: [...syncedSet] }
    },

    async saveBudgetItems(month, drafts, updatedAt) {
      const { error } = await supabase.rpc('upsert_budget_items', {
        p_month: monthDate(month),
        p_items: drafts.map((d) => ({
          id: d.id,
          kind: d.kind,
          category_id: d.categoryId,
          amount: d.amountBase.toString(),
          note: d.note,
          source: d.source,
          recurring_rule_id: d.recurringRuleId ?? null,
          occurrence_count: d.occurrenceCount ?? null,
        })),
        p_updated_at: updatedAt,
      })
      if (error) throw error
    },

    async deleteBudgetItem(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_budget_item', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listSpending(from, to) {
      // Expense and fee rows of one category are summed into one spending figure.
      const totals = new Map<string, CategorySpending>()
      for (const row of await monthRows(from, to, SPENDING_KINDS)) {
        const key = `${row.month}|${row.categoryId}`
        const spent = -row.totalBase
        const current = totals.get(key)
        if (current) current.spentBase += spent
        else totals.set(key, { month: row.month, categoryId: row.categoryId, spentBase: spent })
      }
      return [...totals.values()].filter((t) => t.spentBase !== 0n)
    },

    async listMonthTotals(from, to) {
      // Fees are spending (4.4), so they fold into the category's expense total.
      const totals = new Map<string, CategoryTotal>()
      for (const row of await monthRows(from, to, REPORT_KINDS)) {
        const kind = row.kind === 'income' ? 'income' : 'expense'
        const key = `${row.month}|${row.categoryId}|${kind}`
        const amount = kind === 'income' ? row.totalBase : -row.totalBase
        const current = totals.get(key)
        if (current) current.totalBase += amount
        else
          totals.set(key, { month: row.month, categoryId: row.categoryId, kind, totalBase: amount })
      }
      return [...totals.values()].filter((t) => t.totalBase !== 0n)
    },

    async daySpending(day) {
      const { data, error } = await supabase
        .from('daily_totals')
        .select('total_base::text')
        .eq('day', day)
        .in('kind', SPENDING_KINDS)
      if (error) throw error
      return data.reduce((sum, row) => sum - BigInt(row.total_base), 0n)
    },

    async listDaySpending(from, to) {
      const totals = new Map<DayKey, bigint>()
      for (const row of await dayRows(from, to, SPENDING_KINDS)) {
        totals.set(row.day, (totals.get(row.day) ?? 0n) - row.totalBase)
      }
      return [...totals].map(([day, spentBase]) => ({ day, spentBase }))
    },

    async listDayTotals(from, to) {
      // Fees are spending (4.4), so they fold into the category's expense total.
      const totals = new Map<string, DayTotal>()
      for (const row of await dayRows(from, to, REPORT_KINDS)) {
        const kind = row.kind === 'income' ? 'income' : 'expense'
        const key = `${row.day}|${row.categoryId}|${kind}`
        const amount = kind === 'income' ? row.totalBase : -row.totalBase
        const current = totals.get(key)
        if (current) current.totalBase += amount
        else totals.set(key, { day: row.day, categoryId: row.categoryId, kind, totalBase: amount })
      }
      return [...totals.values()].filter((t) => t.totalBase !== 0n)
    },

    async listNetWorthSnapshots(from, to) {
      const { data, error } = await supabase
        .from('net_worth_snapshots')
        .select('day, total_base::text')
        .gte('day', from)
        .lte('day', to)
        .order('day', { ascending: true })
      if (error) throw error
      return data.map((row) => ({
        day: row.day as DayKey,
        totalBase: BigInt(row.total_base),
      }))
    },

    async upsertNetWorthSnapshot({ day, totalBase, accountsBase, receivablesBase, payablesBase }) {
      const { error } = await supabase.rpc('upsert_net_worth_snapshot', {
        p_day: day,
        p_total_base: String(totalBase),
        p_accounts_base: String(accountsBase),
        p_receivables_base: String(receivablesBase),
        p_payables_base: String(payablesBase),
      })
      if (error) throw error
    },

    async listRolloverDecisions(fromMonth) {
      const { data, error } = await supabase
        .from('rollover_decisions')
        .select('from_month, category_id, amount_base::text, accepted')
        .eq('from_month', monthDate(fromMonth))
        .is('deleted_at', null)
      if (error) throw error
      return data.map((row) => ({
        fromMonth: monthOfDate(row.from_month),
        categoryId: row.category_id,
        amountBase: BigInt(row.amount_base),
        accepted: row.accepted,
      }))
    },

    async decideRollovers(fromMonth, choices, updatedAt) {
      const { error } = await supabase.rpc('decide_rollovers', {
        p_from_month: monthDate(fromMonth),
        p_items: choices.map((c) => ({ category_id: c.categoryId, accepted: c.accepted })),
        p_updated_at: updatedAt,
      })
      if (error) throw error
    },

    async listContacts() {
      const { data, error } = await supabase
        .from('contacts')
        .select('id, name, phone, source, updated_at, deleted_at')
        .order('name')
      if (error) throw error
      return data.map((row): Contact => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        source: row.source as ContactSource,
        updatedAt: row.updated_at,
        deleted: Boolean(row.deleted_at),
      }))
    },

    async saveContact(draft) {
      const { data, error } = await supabase.rpc('upsert_contact', {
        p_id: draft.id,
        p_name: draft.name,
        p_phone: draft.phone ?? '',
        p_source: draft.source,
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async importContacts(items, updatedAt) {
      const { data, error } = await supabase.rpc('import_contacts', {
        p_items: items,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async deleteContact(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_contact', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreContact(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_contact', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listLoans() {
      const [loansRes, txRes] = await Promise.all([
        supabase
          .from('loans')
          .select(
            'id, contact_id, direction, account_id, asset, principal::text, opened_at, due_at, note, split_expense_id, updated_at',
          )
          .is('deleted_at', null)
          .order('opened_at', { ascending: false }),
        supabase
          .from('transactions')
          .select(
            'id, kind, loan_id, group_id, account_id, asset, amount::text, loan_amount::text, base_amount::text, rate_to_base::text, occurred_at, note, updated_at',
          )
          .in('kind', [
            'loan_out',
            'loan_in',
            'repay_in',
            'repay_out',
            'fee',
            'loan_writeoff_expense',
            'loan_writeoff_income',
          ])
          .not('loan_id', 'is', null)
          .is('deleted_at', null)
          .order('occurred_at', { ascending: false }),
      ])
      if (loansRes.error) throw loansRes.error
      if (txRes.error) throw txRes.error

      const feeByGroup = new Map<string, bigint>()
      const principalGroupByLoan = new Map<string, string>()
      const rateByLoan = new Map<string, string | null>()
      for (const row of txRes.data) {
        if (row.kind === 'fee' && row.group_id) {
          const raw = BigInt(row.amount)
          feeByGroup.set(row.group_id, raw < 0n ? -raw : raw)
        } else if ((row.kind === 'loan_out' || row.kind === 'loan_in') && row.loan_id) {
          if (row.group_id) principalGroupByLoan.set(row.loan_id, row.group_id)
          rateByLoan.set(row.loan_id, row.rate_to_base)
        }
      }

      const byLoan = new Map<string, LoanRepayment[]>()
      const writeOffsByLoan = new Map<string, LoanWriteOff[]>()
      for (const row of txRes.data) {
        if (!row.loan_id) continue
        if (row.kind === 'loan_writeoff_expense' || row.kind === 'loan_writeoff_income') {
          const rawAmt = BigInt(row.amount)
          const unsignedAmt = rawAmt < 0n ? -rawAmt : rawAmt
          const rawBase = BigInt(row.base_amount)
          const wo: LoanWriteOff = {
            id: row.id,
            loanId: row.loan_id,
            asset: row.asset,
            kind: row.kind,
            amount: unsignedAmt,
            loanAmount: row.loan_amount ? BigInt(row.loan_amount) : unsignedAmt,
            baseAmount: rawBase < 0n ? -rawBase : rawBase,
            occurredAt: row.occurred_at,
            note: row.note,
            updatedAt: row.updated_at,
          }
          const list = writeOffsByLoan.get(row.loan_id)
          if (list) list.push(wo)
          else writeOffsByLoan.set(row.loan_id, [wo])
          continue
        }
        if (row.kind !== 'repay_in' && row.kind !== 'repay_out') continue
        const rawAmt = BigInt(row.amount)
        const unsignedAmt = rawAmt < 0n ? -rawAmt : rawAmt
        const rawBase = BigInt(row.base_amount)
        const item: LoanRepayment = {
          id: row.id,
          loanId: row.loan_id,
          accountId: row.account_id,
          asset: row.asset,
          amount: unsignedAmt,
          loanAmount: row.loan_amount ? BigInt(row.loan_amount) : unsignedAmt,
          fee: row.group_id ? (feeByGroup.get(row.group_id) ?? 0n) : 0n,
          baseAmount: rawBase < 0n ? -rawBase : rawBase,
          rateToBase: row.rate_to_base,
          occurredAt: row.occurred_at,
          note: row.note,
          updatedAt: row.updated_at,
        }
        const list = byLoan.get(row.loan_id)
        if (list) list.push(item)
        else byLoan.set(row.loan_id, [item])
      }

      return loansRes.data.map((row): Loan => {
        const principalGroup = principalGroupByLoan.get(row.id)
        return {
          id: row.id,
          contactId: row.contact_id,
          direction: row.direction as LoanDirection,
          accountId: row.account_id,
          asset: row.asset,
          principal: BigInt(row.principal),
          fee: principalGroup ? (feeByGroup.get(principalGroup) ?? 0n) : 0n,
          openedAt: row.opened_at,
          dueAt: row.due_at,
          note: row.note,
          rateToBase: rateByLoan.get(row.id) ?? null,
          splitExpenseId: row.split_expense_id,
          updatedAt: row.updated_at,
          repayments: byLoan.get(row.id) ?? [],
          writeOffs: writeOffsByLoan.get(row.id) ?? [],
        }
      })
    },

    async saveLoan(draft) {
      const { data, error } = await supabase.rpc('upsert_loan', {
        p_id: draft.id,
        p_tx_id: draft.txId,
        p_contact_id: draft.contactId,
        p_direction: draft.direction,
        // Nullable uuid/timestamptz: cast matches generated RPC signature.
        p_account_id: draft.accountId as string,
        p_principal: draft.principal.toString(),
        p_opened_at: draft.openedAt,
        p_due_at: draft.dueAt as string,
        p_note: draft.note,
        p_updated_at: draft.updatedAt,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_source: draft.source,
        p_fee_amount: (draft.fee ?? 0n).toString(),
        p_fee_id: draft.feeId,
        p_asset: draft.asset,
      })
      if (error) throw error
      return data
    },

    async deleteLoan(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_loan', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreLoan(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_loan', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async saveRepayment(draft) {
      const { data, error } = await supabase.rpc('upsert_repayment', {
        p_id: draft.id,
        p_loan_id: draft.loanId,
        p_account_id: draft.accountId,
        p_amount: draft.amount.toString(),
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_updated_at: draft.updatedAt,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_source: draft.source,
        p_fee_amount: (draft.fee ?? 0n).toString(),
        p_fee_id: draft.feeId,
        p_close_loan: draft.closeLoan ?? false,
        p_writeoff_id: draft.writeOffId,
        p_loan_amount: draft.loanAmount != null ? draft.loanAmount.toString() : undefined,
      })
      if (error) throw error
      return data
    },

    async writeOffLoanRemaining(draft) {
      const { data, error } = await supabase.rpc('writeoff_loan_remaining', {
        p_id: draft.id,
        p_loan_id: draft.loanId,
        p_account_id: draft.accountId as string,
        p_occurred_at: draft.occurredAt,
        p_note: draft.note as string,
        p_updated_at: draft.updatedAt,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_source: draft.source,
      })
      if (error) throw error
      return data
    },

    async deleteRepayment(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_repayment', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreRepayment(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_repayment', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async resetUserData() {
      const { error } = await supabase.rpc('reset_user_data')
      if (error) throw error
    },

    async listRecurringRules() {
      const { data, error } = await supabase
        .from('recurring_rules')
        .select(
          'id, kind, account_id, asset, amount::text, category_id, note, tags, freq, interval_unit, interval_count, by_weekday, by_monthday, next_due_date, mode, remind_days_before, ends_at, remaining_occurrences, paused_at, last_posted_at, last_due_date, occurrence_count, updated_at',
        )
        .is('deleted_at', null)
        .order('next_due_date', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error

      type RuleRow = {
        id: string
        kind: string
        account_id: string
        asset: string
        amount: string
        category_id: string
        note: string
        tags: string[] | null
        freq: string
        interval_unit: string
        interval_count: number
        by_weekday: number[] | null
        by_monthday: number | null
        next_due_date: string
        mode: string
        remind_days_before: number
        ends_at: string | null
        remaining_occurrences: number | null
        paused_at: string | null
        last_posted_at: string | null
        last_due_date: string | null
        occurrence_count: number
        updated_at: string
      }

      return ((data ?? []) as unknown as RuleRow[]).map((row): RecurringRule => ({
        id: row.id,
        kind: row.kind as EntryKind,
        accountId: row.account_id,
        asset: row.asset,
        amount: BigInt(row.amount),
        categoryId: row.category_id,
        note: row.note,
        tags: row.tags ?? [],
        freq: row.freq as RecurringFreq,
        intervalUnit: row.interval_unit as RecurringIntervalUnit,
        intervalCount: row.interval_count,
        byWeekday: row.by_weekday,
        byMonthday: row.by_monthday,
        nextDueDate: row.next_due_date as DayKey,
        mode: row.mode as RecurringMode,
        remindDaysBefore: row.remind_days_before,
        endsAt: (row.ends_at as DayKey | null) ?? null,
        remainingOccurrences: row.remaining_occurrences,
        pausedAt: row.paused_at,
        lastPostedAt: row.last_posted_at,
        lastDueDate: (row.last_due_date as DayKey | null) ?? null,
        occurrenceCount: row.occurrence_count,
        updatedAt: row.updated_at,
      }))
    },

    async saveRecurringRule(draft) {
      const { data, error } = await supabase.rpc('upsert_recurring_rule', {
        p_id: draft.id,
        p_kind: draft.kind,
        p_account_id: draft.accountId,
        p_amount: draft.amount.toString(),
        p_category_id: draft.categoryId,
        p_note: draft.note,
        p_tags: draft.tags,
        p_freq: draft.freq,
        p_interval_unit: draft.intervalUnit,
        p_interval_count: draft.intervalCount,
        p_by_weekday: draft.byWeekday as number[],
        p_by_monthday: draft.byMonthday as number,
        p_next_due_date: draft.nextDueDate,
        p_mode: draft.mode,
        p_remind_days_before: draft.remindDaysBefore,
        p_ends_at: draft.endsAt as string,
        p_remaining_occurrences: draft.remainingOccurrences as number,
        p_updated_at: draft.updatedAt,
        p_asset: draft.asset ?? undefined,
      })
      if (error) throw error
      return data
    },

    async deleteRecurringRule(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_recurring_rule', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreRecurringRule(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_recurring_rule', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async setRecurringRulePaused(id, paused, updatedAt) {
      const { data, error } = await supabase.rpc('set_recurring_rule_paused', {
        p_id: id,
        p_paused: paused,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async confirmRecurringOccurrence(draft) {
      const { data, error } = await supabase.rpc('confirm_recurring_occurrence', {
        p_rule_id: draft.ruleId,
        p_tx_id: draft.txId,
        p_amount: draft.amount.toString(),
        p_account_id: draft.accountId,
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_updated_at: draft.updatedAt,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_asset: draft.asset ?? undefined,
      })
      if (error) throw error
      return data
    },

    async skipRecurringOccurrence(ruleId, updatedAt) {
      const { data, error } = await supabase.rpc('skip_recurring_occurrence', {
        p_rule_id: ruleId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async listSmsSenders() {
      const { data, error } = await supabase
        .from('sms_senders')
        .select(
          'id, sender_address, normalized_address, account_id, label, enabled, watermark_ms, created_at, updated_at',
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => ({
        id: row.id,
        senderAddress: row.sender_address,
        normalizedAddress: row.normalized_address,
        accountId: row.account_id,
        label: row.label,
        enabled: row.enabled,
        watermarkMs: Number(row.watermark_ms),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
    },

    async upsertSmsSender(draft) {
      const { error } = await supabase.from('sms_senders').upsert(
        {
          id: draft.id,
          sender_address: draft.senderAddress,
          normalized_address: draft.normalizedAddress,
          account_id: draft.accountId,
          label: draft.label,
          enabled: draft.enabled,
          watermark_ms: draft.watermarkMs,
          updated_at: draft.updatedAt,
          deleted_at: null,
        },
        { onConflict: 'id' },
      )
      if (error) throw error
    },

    async deleteSmsSender(id, updatedAt) {
      const { error } = await supabase
        .from('sms_senders')
        .update({ deleted_at: updatedAt, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async updateSmsSenderWatermark(id, watermarkMs, updatedAt) {
      const { error } = await supabase
        .from('sms_senders')
        .update({ watermark_ms: watermarkMs, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async listNotificationApps() {
      const { data, error } = await supabase
        .from('notification_apps')
        .select(
          'id, package_name, app_name, account_id, label, enabled, watermark_ms, created_at, updated_at',
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => ({
        id: row.id,
        packageName: row.package_name,
        appName: row.app_name,
        accountId: row.account_id,
        label: row.label,
        enabled: row.enabled,
        watermarkMs: Number(row.watermark_ms),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
    },

    async upsertNotificationApp(draft) {
      const { error } = await supabase.from('notification_apps').upsert(
        {
          id: draft.id,
          package_name: draft.packageName,
          app_name: draft.appName,
          account_id: draft.accountId,
          label: draft.label,
          enabled: draft.enabled,
          watermark_ms: draft.watermarkMs,
          updated_at: draft.updatedAt,
          deleted_at: null,
        },
        { onConflict: 'id' },
      )
      if (error) throw error
    },

    async deleteNotificationApp(id, updatedAt) {
      const { error } = await supabase
        .from('notification_apps')
        .update({ deleted_at: updatedAt, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async updateNotificationAppWatermark(id, watermarkMs, updatedAt) {
      const { error } = await supabase
        .from('notification_apps')
        .update({ watermark_ms: watermarkMs, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async listPendingSmsImports() {
      const { data, error } = await supabase
        .from('sms_imports')
        .select(
          'id, source_type, sender_id, notification_app_id, connector_id, connector_meta, sender_address, sms_hash, android_sms_id, received_at, raw_body, status, kind, transfer_direction, account_id, peer_account_id, asset, amount::text, fee::text, title, category_id, loan_id, contact_id, loan_direction, receivable_id, disbursement_item_id, recurring_rule_id, ai_confidence, ai_reason, parse_method, transaction_id, updated_at',
        )
        .eq('status', 'pending')
        .is('deleted_at', null)
        .order('received_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return (data ?? []).map((row) => ({
        id: row.id,
        sourceType: (row.source_type as SmsImportSourceType) ?? 'sms',
        senderId: row.sender_id,
        notificationAppId: row.notification_app_id,
        connectorId: row.connector_id,
        connectorMeta:
          row.connector_meta &&
          typeof row.connector_meta === 'object' &&
          !Array.isArray(row.connector_meta)
            ? (row.connector_meta as Record<string, unknown>)
            : null,
        senderAddress: row.sender_address,
        smsHash: row.sms_hash,
        androidSmsId: row.android_sms_id,
        receivedAt: row.received_at,
        rawBody: row.raw_body,
        status: row.status as SmsImportStatus,
        kind: (row.kind as SmsImportKind | null) ?? null,
        transferDirection: (row.transfer_direction as SmsTransferDirection | null) ?? null,
        accountId: row.account_id,
        peerAccountId: row.peer_account_id,
        asset: (row.asset as FiatCurrency | null) ?? null,
        amount: row.amount !== null ? BigInt(row.amount) : null,
        fee: BigInt(row.fee ?? '0'),
        title: row.title,
        categoryId: row.category_id,
        loanId: row.loan_id,
        contactId: row.contact_id,
        loanDirection: (row.loan_direction as LoanDirection | null) ?? null,
        receivableId: row.receivable_id,
        disbursementItemId: row.disbursement_item_id,
        recurringRuleId: row.recurring_rule_id,
        aiConfidence: (row.ai_confidence as SmsAiConfidence | null) ?? null,
        aiReason: row.ai_reason,
        parseMethod: row.parse_method as SmsParseMethod,
        transactionId: row.transaction_id,
        updatedAt: row.updated_at,
      }))
    },

    async listRecentAccountSmsImports(accountId, sinceIso) {
      const { data, error } = await supabase
        .from('sms_imports')
        .select(
          'id, source_type, sender_id, notification_app_id, connector_id, connector_meta, sender_address, sms_hash, android_sms_id, received_at, raw_body, status, kind, transfer_direction, account_id, peer_account_id, asset, amount::text, fee::text, title, category_id, loan_id, contact_id, loan_direction, receivable_id, disbursement_item_id, recurring_rule_id, ai_confidence, ai_reason, parse_method, transaction_id, updated_at',
        )
        .eq('account_id', accountId)
        .gte('received_at', sinceIso)
        .is('deleted_at', null)
        .order('received_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return (data ?? []).map((row) => ({
        id: row.id,
        sourceType: (row.source_type as SmsImportSourceType) ?? 'sms',
        senderId: row.sender_id,
        notificationAppId: row.notification_app_id,
        connectorId: row.connector_id,
        connectorMeta:
          row.connector_meta &&
          typeof row.connector_meta === 'object' &&
          !Array.isArray(row.connector_meta)
            ? (row.connector_meta as Record<string, unknown>)
            : null,
        senderAddress: row.sender_address,
        smsHash: row.sms_hash,
        androidSmsId: row.android_sms_id,
        receivedAt: row.received_at,
        rawBody: row.raw_body,
        status: row.status as SmsImportStatus,
        kind: (row.kind as SmsImportKind | null) ?? null,
        transferDirection: (row.transfer_direction as SmsTransferDirection | null) ?? null,
        accountId: row.account_id,
        peerAccountId: row.peer_account_id,
        asset: (row.asset as FiatCurrency | null) ?? null,
        amount: row.amount !== null ? BigInt(row.amount) : null,
        fee: BigInt(row.fee ?? '0'),
        title: row.title,
        categoryId: row.category_id,
        loanId: row.loan_id,
        contactId: row.contact_id,
        loanDirection: (row.loan_direction as LoanDirection | null) ?? null,
        receivableId: row.receivable_id,
        disbursementItemId: row.disbursement_item_id,
        recurringRuleId: row.recurring_rule_id,
        aiConfidence: (row.ai_confidence as SmsAiConfidence | null) ?? null,
        aiReason: row.ai_reason,
        parseMethod: row.parse_method as SmsParseMethod,
        transactionId: row.transaction_id,
        updatedAt: row.updated_at,
      }))
    },

    async findExistingSmsHashes(hashes) {
      const chunks = chunkSmsHashes(hashes)
      if (chunks.length === 0) return []
      const found: string[] = []
      for (const chunk of chunks) {
        const { data, error } = await supabase
          .from('sms_imports')
          .select('sms_hash')
          .in('sms_hash', chunk)
        if (error) throw error
        for (const row of data ?? []) {
          found.push(row.sms_hash)
        }
      }
      return found
    },

    async insertSmsImports(drafts) {
      if (drafts.length === 0) return
      const rows = drafts.map((d) => ({
        id: d.id,
        source_type: d.sourceType,
        sender_id: d.senderId,
        notification_app_id: d.notificationAppId,
        connector_id: d.connectorId ?? null,
        connector_meta: (d.connectorMeta ?? null) as never,
        sender_address: d.senderAddress,
        sms_hash: d.smsHash,
        android_sms_id: d.androidSmsId,
        received_at: d.receivedAt,
        raw_body: d.rawBody,
        status: d.status,
        kind: d.kind,
        transfer_direction: d.transferDirection,
        account_id: d.accountId,
        peer_account_id: d.peerAccountId,
        asset: d.asset,
        amount: d.amount !== null ? Number(d.amount) : null,
        fee: Number(d.fee),
        title: d.title,
        category_id: d.categoryId,
        loan_id: d.loanId,
        contact_id: d.contactId,
        loan_direction: d.loanDirection,
        receivable_id: d.receivableId,
        disbursement_item_id: d.disbursementItemId ?? null,
        recurring_rule_id: d.recurringRuleId,
        ai_confidence: d.aiConfidence ?? null,
        ai_reason: d.aiReason ?? null,
        parse_method: d.parseMethod,
        updated_at: d.updatedAt,
      }))
      const { error } = await supabase
        .from('sms_imports')
        .upsert(rows, { onConflict: 'user_id,sms_hash', ignoreDuplicates: true })
      if (error) throw error
    },

    async updateSmsImportPeerAccount(id, peerAccountId, updatedAt) {
      const { error } = await supabase
        .from('sms_imports')
        .update({ peer_account_id: peerAccountId, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async updateSmsImportParsed(id, update, updatedAt) {
      const { error } = await supabase
        .from('sms_imports')
        .update({
          kind: update.kind,
          transfer_direction: update.transferDirection,
          peer_account_id: update.peerAccountId,
          asset: update.asset,
          amount: Number(update.amount),
          fee: Number(update.fee),
          title: update.title,
          category_id: update.categoryId,
          loan_id: update.loanId,
          contact_id: update.contactId,
          loan_direction: update.loanDirection,
          receivable_id: update.receivableId,
          disbursement_item_id: update.disbursementItemId ?? null,
          recurring_rule_id: update.recurringRuleId,
          ai_confidence: update.aiConfidence ?? null,
          ai_reason: update.aiReason ?? null,
          parse_method: update.parseMethod,
          updated_at: updatedAt,
        })
        .eq('id', id)
      if (error) throw error
    },

    async markSmsImportConfirmed(id, transactionId, updatedAt, confirmed) {
      const patch = confirmed
        ? {
            status: 'confirmed',
            transaction_id: transactionId,
            kind: confirmed.kind,
            transfer_direction: confirmed.transferDirection,
            account_id: confirmed.accountId,
            peer_account_id: confirmed.peerAccountId,
            amount: Number(confirmed.amount),
            fee: Number(confirmed.fee),
            title: confirmed.title,
            category_id: confirmed.categoryId,
            loan_id: confirmed.loanId,
            contact_id: confirmed.contactId,
            loan_direction: confirmed.loanDirection,
            receivable_id: confirmed.receivableId,
            disbursement_item_id: confirmed.disbursementItemId,
            recurring_rule_id: confirmed.recurringRuleId,
            updated_at: updatedAt,
          }
        : { status: 'confirmed', transaction_id: transactionId, updated_at: updatedAt }
      const { error } = await supabase.from('sms_imports').update(patch).eq('id', id)
      if (error) throw error
    },

    async dismissSmsImport(id, updatedAt) {
      const { error } = await supabase
        .from('sms_imports')
        .update({ status: 'dismissed', updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async listConnectors() {
      const { data, error } = await supabase
        .from('connectors')
        .select(
          'id, provider, display_name, account_id, funding_account_id, external_id, config, enabled, last_synced_at, watermark_ms, updated_at',
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row): Connector => ({
        id: row.id,
        provider: row.provider as ConnectorProvider,
        displayName: row.display_name,
        accountId: row.account_id,
        fundingAccountId: row.funding_account_id,
        externalId: row.external_id,
        config:
          row.config && typeof row.config === 'object' && !Array.isArray(row.config)
            ? (row.config as ConnectorConfig)
            : {},
        enabled: row.enabled,
        lastSyncedAt: row.last_synced_at,
        watermarkMs: row.watermark_ms,
        updatedAt: row.updated_at,
      }))
    },

    async upsertConnector(draft) {
      const { error } = await supabase.from('connectors').upsert(
        {
          id: draft.id,
          provider: draft.provider,
          display_name: draft.displayName,
          account_id: draft.accountId,
          funding_account_id: draft.fundingAccountId,
          external_id: draft.externalId,
          config: draft.config as never,
          enabled: draft.enabled,
          last_synced_at: draft.lastSyncedAt,
          watermark_ms: draft.watermarkMs,
          updated_at: draft.updatedAt,
          deleted_at: null,
        },
        { onConflict: 'id' },
      )
      if (error) throw error
    },

    async deleteConnector(id, updatedAt) {
      const { error } = await supabase
        .from('connectors')
        .update({ deleted_at: updatedAt, updated_at: updatedAt })
        .eq('id', id)
      if (error) throw error
    },

    async listReceivables() {
      const [recRes, itemsRes, txRes] = await Promise.all([
        supabase
          .from('receivables')
          .select(
            'id, contact_id, payer_name, title, category_id, asset, expected_amount::text, expected_at, note, is_direct_income, settled_at, updated_at',
          )
          .is('deleted_at', null)
          .order('created_at', { ascending: false }),
        supabase
          .from('disbursement_items')
          .select(
            'id, receivable_id, contact_id, recipient_name, planned_amount::text, due_at, note, sort_order, updated_at',
          )
          .is('deleted_at', null)
          .order('sort_order'),
        supabase
          .from('transactions')
          .select(
            'id, kind, group_id, receivable_id, disbursement_item_id, account_id, asset, amount::text, occurred_at, note, updated_at',
          )
          .in('kind', ['income', 'disburse_hold', 'disburse_out', 'fee'])
          .not('receivable_id', 'is', null)
          .is('deleted_at', null)
          .order('occurred_at', { ascending: false }),
      ])
      if (recRes.error) throw recRes.error
      if (itemsRes.error) throw itemsRes.error
      if (txRes.error) throw txRes.error

      const itemsByRec = new Map<string, DisbursementItem[]>()
      for (const row of itemsRes.data) {
        const item: DisbursementItem = {
          id: row.id,
          receivableId: row.receivable_id,
          contactId: row.contact_id,
          recipientName: row.recipient_name,
          plannedAmount: BigInt(row.planned_amount),
          dueAt: row.due_at,
          note: row.note,
          sortOrder: row.sort_order,
          updatedAt: row.updated_at,
        }
        const list = itemsByRec.get(row.receivable_id)
        if (list) list.push(item)
        else itemsByRec.set(row.receivable_id, [item])
      }

      const feeByGroup = new Map<string, bigint>()
      for (const row of txRes.data) {
        if (row.kind === 'fee' && row.group_id) {
          const raw = BigInt(row.amount)
          feeByGroup.set(row.group_id, raw < 0n ? -raw : raw)
        }
      }

      const receiptsByRec = new Map<string, Map<string, ReceivableReceipt>>()
      const payoutsByRec = new Map<string, DisbursementPayout[]>()

      for (const row of txRes.data) {
        if (!row.receivable_id) continue
        if (row.kind === 'disburse_out') {
          const raw = BigInt(row.amount)
          const payout: DisbursementPayout = {
            id: row.id,
            receivableId: row.receivable_id,
            disbursementItemId: row.disbursement_item_id,
            accountId: row.account_id,
            asset: row.asset,
            amount: raw < 0n ? -raw : raw,
            fee: row.group_id ? (feeByGroup.get(row.group_id) ?? 0n) : 0n,
            occurredAt: row.occurred_at,
            note: row.note,
            updatedAt: row.updated_at,
          }
          const list = payoutsByRec.get(row.receivable_id)
          if (list) list.push(payout)
          else payoutsByRec.set(row.receivable_id, [payout])
        } else if (row.kind === 'income' || row.kind === 'disburse_hold') {
          const groupKey = row.group_id ?? row.id
          let groupMap = receiptsByRec.get(row.receivable_id)
          if (!groupMap) {
            groupMap = new Map()
            receiptsByRec.set(row.receivable_id, groupMap)
          }
          const existing = groupMap.get(groupKey) ?? {
            groupId: groupKey,
            receivableId: row.receivable_id,
            accountId: row.account_id,
            asset: row.asset,
            incomeTxId: null,
            holdTxId: null,
            incomeAmount: 0n,
            holdAmount: 0n,
            occurredAt: row.occurred_at,
            note: row.note,
            updatedAt: row.updated_at,
          }
          const amt = BigInt(row.amount)
          if (row.kind === 'income') {
            existing.incomeTxId = row.id
            existing.incomeAmount += amt
          } else {
            existing.holdTxId = row.id
            existing.holdAmount += amt
          }
          groupMap.set(groupKey, existing)
        }
      }

      return recRes.data.map((row): Receivable => ({
        id: row.id,
        contactId: row.contact_id,
        payerName: row.payer_name,
        title: row.title,
        categoryId: row.category_id,
        asset: row.asset as 'BDT' | 'USD',
        expectedAmount: BigInt(row.expected_amount),
        expectedAt: row.expected_at,
        note: row.note,
        isDirectIncome: row.is_direct_income,
        settledAt: row.settled_at,
        updatedAt: row.updated_at,
        items: itemsByRec.get(row.id) ?? [],
        receipts: [...(receiptsByRec.get(row.id)?.values() ?? [])],
        disbursements: payoutsByRec.get(row.id) ?? [],
      }))
    },

    async saveReceivable(draft) {
      const { data, error } = await supabase.rpc('upsert_receivable', {
        p_id: draft.id,
        p_title: draft.title,
        p_contact_id: draft.contactId as string,
        p_payer_name: draft.payerName ?? '',
        p_category_id: draft.categoryId,
        p_asset: draft.asset,
        p_expected_amount: draft.expectedAmount.toString(),
        p_expected_at: draft.expectedAt as string,
        p_note: draft.note ?? '',
        p_items: draft.items.map((it) => ({
          id: it.id,
          contact_id: it.contactId,
          recipient_name: it.recipientName,
          planned_amount: it.plannedAmount.toString(),
          due_at: it.dueAt,
          note: it.note,
        })),
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async deleteReceivable(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_receivable', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreReceivable(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_receivable', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async recordReceivableReceipt(draft) {
      const { data, error } = await supabase.rpc('record_receivable_receipt', {
        p_receivable_id: draft.receivableId,
        p_group_id: draft.groupId,
        p_income_tx_id: draft.incomeTxId,
        p_hold_tx_id: draft.holdTxId,
        p_account_id: draft.accountId,
        p_income_amount: draft.incomeAmount.toString(),
        p_hold_amount: draft.holdAmount.toString(),
        p_occurred_at: draft.occurredAt,
        p_note: draft.note ?? '',
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async deleteReceivableReceipt(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('delete_receivable_receipt', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreReceivableReceipt(groupId, updatedAt) {
      const { data, error } = await supabase.rpc('restore_receivable_receipt', {
        p_group_id: groupId,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async recordDisbursement(draft) {
      const { data, error } = await supabase.rpc('record_disbursement', {
        p_id: draft.id,
        p_receivable_id: draft.receivableId,
        p_disbursement_item_id: draft.disbursementItemId as string,
        p_account_id: draft.accountId,
        p_amount: draft.amount.toString(),
        p_fee_amount: draft.fee.toString(),
        p_fee_id: draft.feeId,
        p_occurred_at: draft.occurredAt,
        p_note: draft.note ?? '',
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async deleteDisbursement(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_disbursement', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreDisbursement(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_disbursement', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async settleReceivableVariance(receivableId, accountId, occurredAt, updatedAt) {
      const { data, error } = await supabase.rpc('settle_receivable_variance', {
        p_receivable_id: receivableId,
        p_account_id: accountId,
        p_occurred_at: occurredAt,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async createDirectIncomeWithDisbursement(draft) {
      const { data, error } = await supabase.rpc('create_direct_income_with_disbursement', {
        p_receivable_id: draft.receivableId,
        p_group_id: draft.groupId,
        p_income_tx_id: draft.incomeTxId,
        p_hold_tx_id: draft.holdTxId,
        p_account_id: draft.accountId,
        p_category_id: draft.categoryId,
        p_total_amount: draft.totalAmount.toString(),
        p_occurred_at: draft.occurredAt,
        p_note: draft.note,
        p_tags: draft.tags,
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_pay_now: draft.payNow,
        p_pay_account_id: (draft.payAccountId ?? draft.accountId) as string,
        p_items: draft.items.map((it) => ({
          id: it.id,
          contact_id: it.contactId,
          recipient_name: it.recipientName,
          planned_amount: it.plannedAmount.toString(),
          due_at: it.dueAt,
          note: it.note,
        })),
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async getSplitExpense(id) {
      const { data: splitRow, error: splitErr } = await supabase
        .from('split_expenses')
        .select(
          'id, group_id, account_id, asset, total_amount::text, my_share::text, category_id, occurred_at, due_at, note, split_mode, updated_at',
        )
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle()
      if (splitErr) throw splitErr
      if (!splitRow) return null

      const allLoans = await this.listLoans()
      return {
        id: splitRow.id,
        groupId: splitRow.group_id,
        accountId: splitRow.account_id,
        asset: splitRow.asset,
        totalAmount: BigInt(splitRow.total_amount),
        myShare: BigInt(splitRow.my_share),
        categoryId: splitRow.category_id,
        occurredAt: splitRow.occurred_at,
        dueAt: splitRow.due_at,
        note: splitRow.note,
        splitMode: splitRow.split_mode as 'equal' | 'custom',
        updatedAt: splitRow.updated_at,
        loans: allLoans.filter((l) => l.splitExpenseId === splitRow.id),
      } satisfies SplitExpense
    },

    async saveSplitExpense(draft) {
      const { data, error } = await supabase.rpc('upsert_split_expense', {
        p_id: draft.id,
        p_group_id: draft.groupId,
        p_expense_tx_id: draft.expenseTxId,
        p_fee_tx_id: draft.feeTxId,
        p_account_id: draft.accountId,
        p_category_id: draft.categoryId,
        p_total_amount: draft.totalAmount.toString(),
        p_my_share: draft.myShare.toString(),
        p_fee_amount: draft.fee.toString(),
        p_occurred_at: draft.occurredAt,
        p_due_at: draft.dueAt as string,
        p_note: draft.note,
        p_tags: draft.tags,
        p_split_mode: draft.splitMode,
        p_participants: draft.participants.map((p) => ({
          contact_id: p.contactId,
          amount: p.amount.toString(),
          loan_id: p.loanId,
          tx_id: p.txId,
        })),
        p_rate_to_base: draft.rateToBase ?? undefined,
        p_updated_at: draft.updatedAt,
      })
      if (error) throw error
      return data
    },

    async deleteSplitExpense(id, updatedAt) {
      const { data, error } = await supabase.rpc('delete_split_expense', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },

    async restoreSplitExpense(id, updatedAt) {
      const { data, error } = await supabase.rpc('restore_split_expense', {
        p_id: id,
        p_updated_at: updatedAt,
      })
      if (error) throw error
      return data
    },
  }
}
