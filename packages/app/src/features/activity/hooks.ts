import {
  BASE_CURRENCY,
  dayKey,
  ENTRY_KIND_LABELS,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatTime,
  isEntryKind,
  isTransferKind,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import type { LedgerTransaction } from '../../data/ledger'
import { useAccounts, type Account } from '../accounts/hooks'
import { useCategories, type Categories } from '../categories/hooks'
import { useLoans } from '../loans/hooks'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useDeleteTransaction, useTransactionList } from '../transactions/hooks'
import { useDeleteTransfer } from '../transfers/hooks'
import type { AmountTone } from './amount-tone'
import { useActivityQuery } from './filters'

export type ActivityRowItem = Extract<ActivityItem, { type: 'row' }>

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
      /** Expense, income and transfers can be edited; adjustments etc. belong to other features. */
      editable: boolean
    }

const NON_ENTRY_TITLES: Record<string, { title: string; icon: string }> = {
  adjustment: { title: 'Balance adjustment', icon: 'scale' },
  transfer_out: { title: 'Transfer', icon: 'arrow-left-right' },
  transfer_in: { title: 'Transfer', icon: 'arrow-left-right' },
  fee: { title: 'Transfer fee', icon: 'receipt-text' },
  loan_out: { title: 'Loan lent', icon: 'arrow-up-right' },
  loan_in: { title: 'Loan borrowed', icon: 'arrow-down-left' },
  repay_in: { title: 'Repayment received', icon: 'hand-coins' },
  repay_out: { title: 'Repayment paid', icon: 'hand-coins' },
}

/** The transfer's direction as account names, e.g. "bKash → Cash"; null for other rows. */
function transferRoute(t: LedgerTransaction, accounts: Account[]) {
  if (t.kind !== 'transfer_out' && t.kind !== 'transfer_in') return null
  const name = (id: string | undefined) =>
    accounts.find((a) => a.id === id)?.name ?? 'Unknown account'
  const [fromId, toId] =
    t.kind === 'transfer_out' ? [t.accountId, t.peer?.accountId] : [t.peer?.accountId, t.accountId]
  return `${name(fromId)} → ${name(toId)}`
}

/** The other side of a cross-currency transfer, e.g. "Received ৳12,245.00"; null otherwise. */
function peerAmountLabel(t: LedgerTransaction, accounts: Account[]) {
  if (!t.peer || t.peer.asset === t.asset) return null
  const scale = assetScale(
    accounts.find((a) => a.id === t.peer?.accountId),
    t.peer.asset,
  )
  return `${t.kind === 'transfer_out' ? 'Received' : 'Sent'} ${formatMoney(
    t.peer.amount < 0n ? -t.peer.amount : t.peer.amount,
    t.peer.asset,
    scale,
  )}`
}

/** Transfer and fee legs are edited and deleted as one group (F16). */
function isGroupRow(t: LedgerTransaction) {
  return isTransferKind(t.kind) && t.groupId !== null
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

function loanTitle(kind: string, contactName: string): string | null {
  switch (kind) {
    case 'loan_out':
      return `Lent to ${contactName}`
    case 'loan_in':
      return `Borrowed from ${contactName}`
    case 'repay_in':
      return `Repayment from ${contactName}`
    case 'repay_out':
      return `Repaid ${contactName}`
    default:
      return null
  }
}

function toRow(
  t: LedgerTransaction,
  accounts: Account[],
  categories: Categories | undefined,
  loanContacts: ReadonlyMap<string, string>,
): ActivityRowItem {
  const account = accounts.find((a) => a.id === t.accountId)
  const scale = assetScale(account, t.asset)
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const entry = isEntryKind(t.kind)
  const other = NON_ENTRY_TITLES[t.kind]
  const contactName = t.loanId ? loanContacts.get(t.loanId) : undefined
  const loanLabel = contactName ? loanTitle(t.kind, contactName) : null
  const name = category?.name ?? loanLabel ?? other?.title ?? 'Transaction'
  const note = t.note?.trim()
  const route = transferRoute(t, accounts)

  return {
    type: 'row',
    key: t.id,
    id: t.id,
    title: note || route || name,
    subtitle: route
      ? [note ? route : 'Transfer', peerAmountLabel(t, accounts)].filter(Boolean).join(' · ')
      : [note ? name : null, account?.name].filter(Boolean).join(' · '),
    time: formatTime(t.occurredAt),
    amountLabel: signedLabel(t.amount, t.asset, scale),
    // Fees are spending (system-design 4.4), so they read like expenses.
    tone:
      t.kind === 'income'
        ? 'income'
        : t.kind === 'expense' || t.kind === 'fee'
          ? 'expense'
          : 'neutral',
    icon: category?.icon ?? other?.icon ?? 'receipt',
    color: category?.color,
    editable: entry || isGroupRow(t),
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
  /** The other side of a cross-currency transfer. */
  peerAmountLabel: string | null
  dateLabel: string
  tags: string[]
  sourceLabel: string
  editable: boolean
  loanId: string | null
  contactName: string | null
}

function toDetails(
  t: LedgerTransaction,
  accounts: Account[],
  categories: Categories | undefined,
  loanContacts: ReadonlyMap<string, string>,
): TransactionDetails {
  const row = toRow(t, accounts, categories, loanContacts)
  const account = accounts.find((a) => a.id === t.accountId)
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const parent = category?.parentId ? categories?.byId.get(category.parentId) : undefined
  const contactName = t.loanId ? (loanContacts.get(t.loanId) ?? null) : null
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
    accountName: transferRoute(t, accounts) ?? account?.name ?? 'Unknown account',
    peerAmountLabel: peerAmountLabel(t, accounts),
    dateLabel: `${formatDayHeading(dayKey(t.occurredAt))}, ${formatTime(t.occurredAt)}`,
    tags: t.tags.map((tag) => tag.name),
    sourceLabel: SOURCE_LABELS[t.source] ?? t.source,
    editable: row.editable,
    loanId: t.loanId,
    contactName,
  }
}

function useLoanContactMap() {
  const loans = useLoans()
  return useMemo(() => {
    const map = new Map<string, string>()
    for (const loan of loans.data?.items ?? []) {
      map.set(loan.id, loan.contactName)
    }
    return map
  }, [loans.data])
}

/** Transaction rows for lists, with category, account and loan contact names resolved. */
export function useTransactionRows(transactions: readonly LedgerTransaction[]) {
  const accounts = useAccounts()
  const categories = useCategories()
  const loanContacts = useLoanContactMap()
  return useMemo(
    () => transactions.map((t) => toRow(t, accounts.data ?? [], categories.data, loanContacts)),
    [transactions, accounts.data, categories.data, loanContacts],
  )
}

/**
 * The details sheet over a list of loaded transactions (F9): open by id, then edit or delete.
 * Activity and Home both use it.
 */
export function useTransactionDetails(transactions: readonly LedgerTransaction[]) {
  const accounts = useAccounts()
  const categories = useCategories()
  const loanContacts = useLoanContactMap()
  const router = useAppRouter()
  const deletion = useDeleteTransaction()
  const transferDeletion = useDeleteTransfer()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const selectedTransaction = useMemo(
    () => (selectedId ? (transactions.find((t) => t.id === selectedId) ?? null) : null),
    [selectedId, transactions],
  )

  const selected = useMemo(
    () =>
      selectedTransaction
        ? toDetails(selectedTransaction, accounts.data ?? [], categories.data, loanContacts)
        : null,
    [selectedTransaction, accounts.data, categories.data, loanContacts],
  )

  return {
    selected,
    openDetails: (id: string) => setSelectedId(id),
    closeDetails: () => setSelectedId(null),
    editSelected: () => {
      if (!selectedId) return
      setSelectedId(null)
      router.push(ROUTES.transaction(selectedId))
    },
    deleteSelected: () => {
      const t = selectedTransaction
      if (!t) return
      setSelectedId(null)
      const removal =
        isGroupRow(t) && t.groupId ? transferDeletion.remove(t.groupId) : deletion.remove(t.id)
      removal.catch(() => {})
    },
  }
}

/** Activity tab (F9): the filtered list as day headings and rows, loaded page by page. */
export function useActivity() {
  const { filter, chips, rangeActive } = useActivityQuery()
  const list = useTransactionList(filter)
  const transactions = useMemo(
    () => (list.data?.pages ?? []).flatMap((page) => page.items),
    [list.data],
  )
  const rows = useTransactionRows(transactions)
  const details = useTransactionDetails(transactions)

  const items = useMemo<ActivityItem[]>(() => {
    const result: ActivityItem[] = []
    let currentDay: string | null = null
    transactions.forEach((t, i) => {
      const day = dayKey(t.occurredAt)
      if (day !== currentDay) {
        currentDay = day
        result.push({ type: 'day', key: `day:${day}`, label: formatDayHeading(day) })
      }
      const row = rows[i]
      if (row) result.push(row)
    })
    return result
  }, [transactions, rows])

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
    ...details,
  }
}
