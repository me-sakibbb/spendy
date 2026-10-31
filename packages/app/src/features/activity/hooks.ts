import {
  BASE_CURRENCY,
  dayKey,
  ENTRY_KIND_LABELS,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatTime,
  isEntryKind,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import type { LedgerTransaction } from '../../data/ledger'
import { useAccounts, type Account } from '../accounts/hooks'
import { useCategories, type Categories } from '../categories/hooks'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useDeleteTransaction, useTransactionList } from '../transactions/hooks'
import type { AmountTone } from './amount-tone'
import { useActivityQuery } from './filters'

export type ActivityItem =
  | { type: 'day'; key: string; label: string }
  | {
      type: 'row'
      key: string
      id: string
      title: string
      /** Category and account; the time sits under the amount. */
      subtitle: string
      time: string
      amountLabel: string
      tone: AmountTone
      icon: string
      /** Category color; none for rows without a category. */
      color?: string
      /** Expense and income can be edited; adjustments etc. are owned by other features. */
      editable: boolean
    }

const NON_ENTRY_TITLES: Record<string, { title: string; icon: string }> = {
  adjustment: { title: 'Balance adjustment', icon: 'scale' },
}

/** Decimals of the asset a row moved, from the account that holds it. */
function assetScale(account: Account | undefined, asset: string) {
  return (
    account?.holdings.find((h) => h.asset === asset)?.scale ??
    (account?.asset === asset ? account.scale : 2)
  )
}

function signedLabel(amount: bigint, asset: string, scale: number) {
  const money = formatMoney(amount, asset, scale)
  return amount > 0n ? `+${money}` : money
}

function toRow(
  t: LedgerTransaction,
  accounts: Account[],
  categories: Categories | undefined,
): Extract<ActivityItem, { type: 'row' }> {
  const account = accounts.find((a) => a.id === t.accountId)
  const scale = assetScale(account, t.asset)
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const entry = isEntryKind(t.kind)
  const other = NON_ENTRY_TITLES[t.kind]
  const name = category?.name ?? other?.title ?? 'Transaction'
  const note = t.note?.trim()

  return {
    type: 'row',
    key: t.id,
    id: t.id,
    title: note || name,
    subtitle: [note ? name : null, account?.name].filter(Boolean).join(' · '),
    time: formatTime(t.occurredAt),
    amountLabel: signedLabel(t.amount, t.asset, scale),
    tone: t.kind === 'income' ? 'income' : t.kind === 'expense' ? 'expense' : 'neutral',
    icon: category?.icon ?? other?.icon ?? 'receipt',
    color: category?.color,
    editable: entry,
  }
}

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Added by hand',
  nl: 'Typed as a sentence',
  voice: 'Voice',
  receipt: 'Receipt scan',
  recurring: 'Recurring',
  sms: 'SMS',
}

/** Everything the details sheet shows for one transaction. */
export type TransactionDetails = {
  id: string
  kindLabel: string
  amountLabel: string
  tone: AmountTone
  /** "≈ ৳1,224.50" for non-BDT rows, at the rate when it was logged. */
  baseLabel: string | null
  note: string | null
  categoryLabel: string | null
  icon: string
  color?: string
  accountName: string
  dateLabel: string
  tags: string[]
  sourceLabel: string
  editable: boolean
}

function toDetails(
  t: LedgerTransaction,
  accounts: Account[],
  categories: Categories | undefined,
): TransactionDetails {
  const row = toRow(t, accounts, categories)
  const account = accounts.find((a) => a.id === t.accountId)
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const parent = category?.parentId ? categories?.byId.get(category.parentId) : undefined
  return {
    id: t.id,
    kindLabel: isEntryKind(t.kind)
      ? ENTRY_KIND_LABELS[t.kind]
      : (NON_ENTRY_TITLES[t.kind]?.title ?? 'Transaction'),
    amountLabel: row.amountLabel,
    tone: row.tone,
    baseLabel:
      t.asset === BASE_CURRENCY
        ? null
        : `≈ ${signedLabel(t.baseAmount, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`,
    note: t.note?.trim() || null,
    categoryLabel: category ? (parent ? `${parent.name} › ${category.name}` : category.name) : null,
    icon: row.icon,
    color: row.color,
    accountName: account?.name ?? 'Unknown account',
    dateLabel: `${formatDayHeading(dayKey(t.occurredAt))}, ${formatTime(t.occurredAt)}`,
    tags: t.tags.map((tag) => tag.name),
    sourceLabel: SOURCE_LABELS[t.source] ?? t.source,
    editable: row.editable,
  }
}

/** Activity tab (F9): the filtered list as day headings and rows, loaded page by page. */
export function useActivity() {
  const { filter, chips, rangeActive } = useActivityQuery()
  const list = useTransactionList(filter)
  const accounts = useAccounts()
  const categories = useCategories()
  const router = useAppRouter()
  const deletion = useDeleteTransaction()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const selected = useMemo(() => {
    if (!selectedId) return null
    for (const page of list.data?.pages ?? []) {
      const t = page.items.find((item) => item.id === selectedId)
      if (t) return toDetails(t, accounts.data ?? [], categories.data)
    }
    return null
  }, [selectedId, list.data, accounts.data, categories.data])

  const items = useMemo<ActivityItem[]>(() => {
    const result: ActivityItem[] = []
    let currentDay: string | null = null
    for (const page of list.data?.pages ?? []) {
      for (const t of page.items) {
        const day = dayKey(t.occurredAt)
        if (day !== currentDay) {
          currentDay = day
          result.push({ type: 'day', key: `day:${day}`, label: formatDayHeading(day) })
        }
        result.push(toRow(t, accounts.data ?? [], categories.data))
      }
    }
    return result
  }, [list.data, accounts.data, categories.data])

  return {
    items,
    chips,
    rangeActive,
    hasFilters: chips.length > 0 || filter.search !== '',
    isPending: list.isPending,
    isError: list.isError,
    refetch: () => void list.refetch(),
    loadMore: () => {
      if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage()
    },
    isLoadingMore: list.isFetchingNextPage,
    /** Details sheet: opened by tapping a row. */
    selected,
    openDetails: (id: string) => setSelectedId(id),
    closeDetails: () => setSelectedId(null),
    editSelected: () => {
      if (!selectedId) return
      setSelectedId(null)
      router.push(ROUTES.transaction(selectedId))
    },
    deleteSelected: () => {
      if (!selectedId) return
      setSelectedId(null)
      deletion.remove(selectedId).catch(() => {})
    },
  }
}
