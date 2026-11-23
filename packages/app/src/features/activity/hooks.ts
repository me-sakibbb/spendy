import {
  assetMarket,
  BASE_CURRENCY,
  dayKey,
  displayAssetCode,
  ENTRY_KIND_LABELS,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatRate,
  formatTime,
  isEntryKind,
  isStablecoin,
  isTradeKind,
  isTransferKind,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import type { LedgerTransaction } from '../../data/ledger'
import { useAccounts, useAssets, type Account } from '../accounts/hooks'
import { useCategories, type Categories } from '../categories/hooks'
import { useDeleteTrade } from '../crypto/hooks'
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
  trade_out: { title: 'Crypto conversion', icon: 'bitcoin' },
  trade_in: { title: 'Crypto conversion', icon: 'bitcoin' },
  fee: { title: 'Fee', icon: 'receipt-text' },
  loan_out: { title: 'Loan lent', icon: 'arrow-up-right' },
  loan_in: { title: 'Loan borrowed', icon: 'arrow-down-left' },
  repay_in: { title: 'Repayment received', icon: 'hand-coins' },
  repay_out: { title: 'Repayment paid', icon: 'hand-coins' },
}

/** The transfer's direction as account names, e.g. "bKash → Cash"; null for other rows. */
function transferRoute(t: LedgerTransaction, accounts: Account[]) {
  if (t.kind !== 'transfer_out' && t.kind !== 'transfer_in') return null
  const name = (id: string | undefined) =>
    accounts.find((a) => a.id === id)?.name ?? 'Deleted account'
  const [fromId, toId] =
    t.kind === 'transfer_out' ? [t.accountId, t.peer?.accountId] : [t.peer?.accountId, t.accountId]
  return `${name(fromId)} → ${name(toId)}`
}

/** The trade's pair direction, e.g. "USDT → BTC" or "USD → AAPL"; null for other rows. */
function tradeRoute(t: LedgerTransaction) {
  if (!isTradeKind(t.kind) || !t.peer) return null
  const [fromAsset, toAsset] =
    t.kind === 'trade_out' ? [t.asset, t.peer.asset] : [t.peer.asset, t.asset]
  return `${displayAssetCode(fromAsset)} → ${displayAssetCode(toAsset)}`
}

function isStockTrade(t: LedgerTransaction): boolean {
  return (
    isTradeKind(t.kind) &&
    (assetMarket(t.asset) !== null || (t.peer ? assetMarket(t.peer.asset) !== null : false))
  )
}

/** The other side of a cross-currency transfer or crypto trade, e.g. "Received 0.0015 BTC". */
function peerAmountLabel(
  t: LedgerTransaction,
  accounts: Account[],
  assetScales: ReadonlyMap<string, number>,
) {
  if (!t.peer) return null
  if (!isTradeKind(t.kind) && t.peer.asset === t.asset) return null
  const scale = assetScale(
    accounts.find((a) => a.id === t.peer?.accountId),
    t.peer.asset,
    assetScales,
  )
  const verb = t.kind === 'transfer_out' || t.kind === 'trade_out' ? 'Received' : 'Sold'
  return `${verb} ${formatMoney(
    t.peer.amount < 0n ? -t.peer.amount : t.peer.amount,
    t.peer.asset,
    scale,
  )}`
}

/** Transfer, trade and non-loan fee legs are edited and deleted as one group (F8, F16, F36). */
function isGroupRow(t: LedgerTransaction) {
  if (t.loanId !== null) return false
  return (isTransferKind(t.kind) || isTradeKind(t.kind)) && t.groupId !== null
}

/** Decimals of the asset a row moved, from the catalog or account that holds it. */
function assetScale(
  account: Account | undefined,
  asset: string,
  assetScales?: ReadonlyMap<string, number>,
) {
  return (
    assetScales?.get(asset) ??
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
  assetScales: ReadonlyMap<string, number>,
): ActivityRowItem {
  const account = accounts.find((a) => a.id === t.accountId)
  const scale = assetScale(account, t.asset, assetScales)
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const entry = isEntryKind(t.kind)
  const stockTrade = isStockTrade(t)
  const other = stockTrade
    ? { title: 'Stock trade', icon: 'trending-up' }
    : NON_ENTRY_TITLES[t.kind]
  const contactName = t.loanId ? loanContacts.get(t.loanId) : undefined
  const loanLabel = contactName ? loanTitle(t.kind, contactName) : null
  const name = category?.name ?? loanLabel ?? other?.title ?? 'Transaction'
  const note = t.note?.trim()
  const route = transferRoute(t, accounts)
  const trade = tradeRoute(t)
  const peer = peerAmountLabel(t, accounts, assetScales)

  return {
    type: 'row',
    key: t.id,
    id: t.id,
    title: note || route || trade || name,
    subtitle: route
      ? [note ? route : 'Transfer', peer].filter(Boolean).join(' · ')
      : trade
        ? [note ? trade : (account?.name ?? 'Deleted account'), peer].filter(Boolean).join(' · ')
        : [note ? name : null, account?.name ?? 'Deleted account'].filter(Boolean).join(' · '),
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
  /** "1 USD = ৳125.00" when logged with an exchange rate (F35). */
  rateLabel: string | null
  /** Realized P&L on crypto sell legs, e.g. "+৳4,250.00" (F34). */
  realizedPnlLabel: string | null
  realizedPnlTone: 'income' | 'expense' | 'neutral'
  note: string | null
  categoryLabel: string | null
  icon: string
  color?: string
  accountName: string
  /** The other side of a cross-currency transfer or crypto trade. */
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
  assetScales: ReadonlyMap<string, number>,
): TransactionDetails {
  const row = toRow(t, accounts, categories, loanContacts, assetScales)
  const account = accounts.find((a) => a.id === t.accountId)
  const peerAccount = t.peer ? accounts.find((a) => a.id === t.peer?.accountId) : undefined
  const category = t.categoryId ? categories?.byId.get(t.categoryId) : undefined
  const parent = category?.parentId ? categories?.byId.get(category.parentId) : undefined
  const contactName = t.loanId ? (loanContacts.get(t.loanId) ?? null) : null
  const realized = isStablecoin(t.asset) ? null : t.realizedPnlBase
  const realizedPnlLabel =
    realized !== null ? signedLabel(realized, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale) : null
  const realizedPnlTone: TransactionDetails['realizedPnlTone'] =
    realized === null || realized === 0n ? 'neutral' : realized > 0n ? 'income' : 'expense'

  const tradeAccountLabel =
    isTradeKind(t.kind) && t.peer && t.peer.accountId !== t.accountId
      ? t.kind === 'trade_out'
        ? `${account?.name ?? 'Deleted account'} → ${peerAccount?.name ?? 'Deleted account'}`
        : `${peerAccount?.name ?? 'Deleted account'} → ${account?.name ?? 'Deleted account'}`
      : null

  return {
    id: t.id,
    kindLabel: isEntryKind(t.kind)
      ? ENTRY_KIND_LABELS[t.kind]
      : isStockTrade(t)
        ? 'Stock trade'
        : (NON_ENTRY_TITLES[t.kind]?.title ?? 'Transaction'),
    amountLabel: row.amountLabel,
    tone: row.tone,
    baseLabel:
      t.asset === BASE_CURRENCY
        ? null
        : `≈ ${signedLabel(t.baseAmount, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`,
    rateLabel:
      t.asset !== BASE_CURRENCY && t.rateToBase
        ? `1 ${displayAssetCode(t.asset)} = ৳${formatRate(t.rateToBase, 2)}`
        : null,
    realizedPnlLabel,
    realizedPnlTone,
    note: t.note?.trim() || null,
    categoryLabel: category ? (parent ? `${parent.name} › ${category.name}` : category.name) : null,
    icon: row.icon,
    color: row.color,
    accountName:
      transferRoute(t, accounts) ?? tradeAccountLabel ?? account?.name ?? 'Deleted account',
    peerAmountLabel: peerAmountLabel(t, accounts, assetScales),
    dateLabel: `${formatDayHeading(dayKey(t.occurredAt))}, ${formatTime(t.occurredAt)}`,
    tags: t.tags.map((tag) => tag.name),
    sourceLabel: SOURCE_LABELS[t.source] ?? t.source,
    editable: row.editable,
    loanId: t.loanId,
    contactName,
  }
}

function useAssetScaleMap() {
  const assets = useAssets()
  return useMemo(() => {
    const map = new Map<string, number>()
    for (const a of assets.data?.list ?? []) map.set(a.code, a.scale)
    return map
  }, [assets.data])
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
  const assetScales = useAssetScaleMap()
  return useMemo(
    () =>
      transactions.map((t) =>
        toRow(t, accounts.data ?? [], categories.data, loanContacts, assetScales),
      ),
    [transactions, accounts.data, categories.data, loanContacts, assetScales],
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
  const assetScales = useAssetScaleMap()
  const router = useAppRouter()
  const deletion = useDeleteTransaction()
  const transferDeletion = useDeleteTransfer()
  const tradeDeletion = useDeleteTrade()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const selectedTransaction = useMemo(
    () => (selectedId ? (transactions.find((t) => t.id === selectedId) ?? null) : null),
    [selectedId, transactions],
  )

  const selected = useMemo(
    () =>
      selectedTransaction
        ? toDetails(
            selectedTransaction,
            accounts.data ?? [],
            categories.data,
            loanContacts,
            assetScales,
          )
        : null,
    [selectedTransaction, accounts.data, categories.data, loanContacts, assetScales],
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
      if (isTradeKind(t.kind) && t.groupId) {
        tradeDeletion.remove(t.groupId).catch(() => {})
        return
      }
      if (t.kind === 'fee' && t.groupId) {
        if (t.groupKind === 'expense') {
          deletion.remove(t.groupId).catch(() => {})
          return
        }
        if (t.groupKind === 'trade_out' || t.note === 'Trade fee') {
          tradeDeletion.remove(t.groupId).catch(() => {})
          return
        }
        transferDeletion.remove(t.groupId).catch(() => {})
        return
      }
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
