import {
  BASE_CURRENCY,
  dayKey,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  proRataReceiptSplit,
  receivableDueState,
  receivableNetWorthTotals,
  summarizeReceivable,
  type ReceivableDueState,
  type ReceivableStatus,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import type {
  DirectIncomeDisbursementDraft,
  DisbursementItem,
  DisbursementPayout,
  DisbursementPayoutDraft,
  Receivable,
  ReceivableDraft,
  ReceivableReceipt,
  ReceivableReceiptDraft,
} from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useHaptics, useLedger } from '../../provider/services'
import { useAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories } from '../categories/hooks'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'

export function useReceivablesQuery() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.receivables(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listReceivables(),
  })
}

export type DisbursementItemView = DisbursementItem & {
  paidAmount: bigint
  remainingAmount: bigint
  paid: boolean
  plannedLabel: string
  paidLabel: string
  remainingLabel: string
  payouts: DisbursementPayoutView[]
}

export type ReceivableReceiptView = ReceivableReceipt & {
  accountName: string
  grossAmount: bigint
  grossLabel: string
  incomeLabel: string
  holdLabel: string
  dateLabel: string
}

export type DisbursementPayoutView = DisbursementPayout & {
  accountName: string
  recipientName: string
  amountLabel: string
  feeLabel: string | null
  dateLabel: string
}

export type ReceivableView = Receivable & {
  scale: number
  payerLabel: string
  categoryName: string
  categoryIcon: string
  categoryColor: string
  receivedGross: bigint
  receivedIncome: bigint
  heldTotal: bigint
  disbursedTotal: bigint
  remainingToReceive: bigint
  plannedDisbursement: bigint
  remainingToDisburse: bigint
  netDisbursementBalance: bigint
  preDisbursedAdvance: bigint
  overDisbursedAmount: bigint
  status: ReceivableStatus
  hasVariance: boolean
  receiveProgress: number
  disburseProgress: number
  dueState: ReceivableDueState
  dueDaysDelta: number | null
  dueLabel: string | null
  expectedLabel: string
  receivedGrossLabel: string
  receivedIncomeLabel: string
  remainingToReceiveLabel: string
  plannedDisbursementLabel: string
  disbursedTotalLabel: string
  remainingToDisburseLabel: string
  netDisbursementLabel: string
  preDisbursedLabel: string
  overDisbursedLabel: string
  /** Expected net income = expectedAmount - max(plannedDisbursement, disbursedTotal). */
  expectedNetIncome: bigint
  expectedNetIncomeLabel: string
  /** Effective net income shown in UI (reflects over-disbursement immediately). */
  effectiveNetIncome: bigint
  effectiveNetIncomeLabel: string
  itemViews: DisbursementItemView[]
  receiptViews: ReceivableReceiptView[]
  disbursementViews: DisbursementPayoutView[]
  unlinkedDisbursementViews: DisbursementPayoutView[]
}

function formatReceivableDueLabel(
  dueAt: string | null,
  state: ReceivableDueState,
  daysDelta: number | null,
): string | null {
  if (!dueAt) return null
  if (state === 'none') return `Expected ${formatDayHeading(dayKey(dueAt))}`
  if (state === 'due_today') return 'Expected today'
  if (state === 'overdue' && daysDelta !== null) {
    const days = Math.abs(daysDelta)
    return days === 1 ? '1 day overdue' : `${days} days overdue`
  }
  if (state === 'due_soon' && daysDelta !== null) {
    return daysDelta === 1 ? 'Expected tomorrow' : `Expected in ${daysDelta} days`
  }
  return `Expected ${formatDayHeading(dayKey(dueAt))}`
}

function assetScale(asset: string, accounts: readonly Account[]): number {
  const match = accounts.find((a) => a.asset === asset)
  if (match) return match.scale
  return asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
}

export function useReceivables() {
  const receivablesQuery = useReceivablesQuery()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const ratesQuery = useRates()
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listContacts(),
  })

  const data = useMemo(() => {
    if (!receivablesQuery.data) return null
    const accounts = accountsQuery.data ?? []
    const contacts = contactsQuery.data ?? []
    const categoryById = categoriesQuery.data?.byId
    const rates = ratesQuery.data ?? {
      usdBdt: null,
      usdtBdt: null,
      pricesUsdt: {},
      stockPrices: {},
    }
    const accountById = new Map(accounts.map((a) => [a.id, a]))
    const contactById = new Map(contacts.map((c) => [c.id, c]))
    const today = dayKey(new Date())

    const items: ReceivableView[] = receivablesQuery.data.map((rec) => {
      const scale = assetScale(rec.asset, accounts)
      const fmt = (amt: bigint) => formatMoney(amt, rec.asset, scale)
      const category = categoryById?.get(rec.categoryId)
      const contact = rec.contactId ? contactById.get(rec.contactId) : undefined
      const payerLabel =
        contact?.name ?? rec.payerName ?? (rec.isDirectIncome ? 'Direct income' : 'Receivable')

      const summary = summarizeReceivable({
        expectedAmount: rec.expectedAmount,
        settledAt: rec.settledAt,
        plannedDisbursements: rec.items.map((i) => i.plannedAmount),
        receiptIncomes: rec.receipts.map((r) => r.incomeAmount),
        receiptHolds: rec.receipts.map((r) => r.holdAmount),
        disbursementsOut: rec.disbursements.map((d) => d.amount),
      })

      const due = receivableDueState(rec.expectedAt, summary.status === 'settled', today)
      const dueLabel = formatReceivableDueLabel(rec.expectedAt, due.state, due.daysDelta)

      const paidByItem = new Map<string, bigint>()
      for (const d of rec.disbursements) {
        if (!d.disbursementItemId) continue
        paidByItem.set(
          d.disbursementItemId,
          (paidByItem.get(d.disbursementItemId) ?? 0n) + d.amount,
        )
      }

      const itemById = new Map(rec.items.map((i) => [i.id, i]))

      const disbursementViews: DisbursementPayoutView[] = rec.disbursements.map((d) => ({
        ...d,
        accountName: accountById.get(d.accountId)?.name ?? 'Deleted account',
        recipientName:
          (d.disbursementItemId ? itemById.get(d.disbursementItemId)?.recipientName : null) ??
          'Disbursement',
        amountLabel: fmt(d.amount),
        feeLabel: d.fee > 0n ? fmt(d.fee) : null,
        dateLabel: formatDayHeading(dayKey(d.occurredAt)),
      }))

      const payoutsByItem = new Map<string, DisbursementPayoutView[]>()
      const unlinkedDisbursementViews: DisbursementPayoutView[] = []
      for (const dv of disbursementViews) {
        if (dv.disbursementItemId && itemById.has(dv.disbursementItemId)) {
          const list = payoutsByItem.get(dv.disbursementItemId)
          if (list) list.push(dv)
          else payoutsByItem.set(dv.disbursementItemId, [dv])
        } else {
          unlinkedDisbursementViews.push(dv)
        }
      }

      const itemViews: DisbursementItemView[] = rec.items.map((item) => {
        const paidAmount = paidByItem.get(item.id) ?? 0n
        const remainingAmount =
          item.plannedAmount > paidAmount ? item.plannedAmount - paidAmount : 0n
        return {
          ...item,
          paidAmount,
          remainingAmount,
          paid: remainingAmount === 0n,
          plannedLabel: fmt(item.plannedAmount),
          paidLabel: fmt(paidAmount),
          remainingLabel: fmt(remainingAmount),
          payouts: payoutsByItem.get(item.id) ?? [],
        }
      })

      const receiptViews: ReceivableReceiptView[] = rec.receipts.map((r) => {
        const gross = r.incomeAmount + r.holdAmount
        return {
          ...r,
          accountName: accountById.get(r.accountId)?.name ?? 'Deleted account',
          grossAmount: gross,
          grossLabel: fmt(gross),
          incomeLabel: fmt(r.incomeAmount),
          holdLabel: fmt(r.holdAmount),
          dateLabel: formatDayHeading(dayKey(r.occurredAt)),
        }
      })

      const effectiveDisbursement =
        summary.disbursedTotal > summary.plannedDisbursement
          ? summary.disbursedTotal
          : summary.plannedDisbursement
      const expectedNetIncome = rec.expectedAmount - effectiveDisbursement
      const effectiveReceivedIncome = summary.receivedIncome - summary.overDisbursedAmount
      const effectiveNetIncome =
        summary.remainingToReceive === 0n ? effectiveReceivedIncome : expectedNetIncome

      const absNet =
        summary.netDisbursementBalance < 0n
          ? -summary.netDisbursementBalance
          : summary.netDisbursementBalance

      return {
        ...rec,
        scale,
        payerLabel,
        categoryName: category?.name ?? 'Income',
        categoryIcon: category?.icon ?? 'coins',
        categoryColor: category?.color ?? '#3DDC97',
        ...summary,
        dueState: due.state,
        dueDaysDelta: due.daysDelta,
        dueLabel,
        expectedLabel: fmt(rec.expectedAmount),
        receivedGrossLabel: fmt(summary.receivedGross),
        receivedIncomeLabel: fmt(summary.receivedIncome),
        remainingToReceiveLabel: fmt(summary.remainingToReceive),
        plannedDisbursementLabel: fmt(summary.plannedDisbursement),
        disbursedTotalLabel: fmt(summary.disbursedTotal),
        remainingToDisburseLabel: fmt(summary.remainingToDisburse),
        netDisbursementLabel: fmt(absNet),
        preDisbursedLabel: fmt(summary.preDisbursedAdvance),
        overDisbursedLabel: fmt(summary.overDisbursedAmount),
        expectedNetIncome,
        expectedNetIncomeLabel: fmt(expectedNetIncome),
        effectiveNetIncome,
        effectiveNetIncomeLabel: fmt(effectiveNetIncome),
        itemViews,
        receiptViews,
        disbursementViews,
        unlinkedDisbursementViews,
      }
    })

    const nw = receivableNetWorthTotals(
      items.map((r) => ({
        asset: r.asset,
        netDisbursementBalance: r.netDisbursementBalance,
        preDisbursedAdvance: r.preDisbursedAdvance,
      })),
      rates,
    )

    let totalExpectedPendingBase = 0n
    let totalExpectedNetPendingBase = 0n
    for (const r of items) {
      if (r.remainingToReceive <= 0n) continue
      const remainingNet =
        r.expectedNetIncome > r.receivedIncome ? r.expectedNetIncome - r.receivedIncome : 0n
      // Simple BDT summary display
      const mult = r.asset === 'USD' && rates.usdBdt ? BigInt(Math.round(Number(rates.usdBdt))) : 1n
      totalExpectedPendingBase += r.remainingToReceive * mult
      totalExpectedNetPendingBase += remainingNet * mult
    }

    const byId = new Map(items.map((r) => [r.id, r]))

    return {
      items,
      byId,
      totalExpectedPendingLabel: formatMoney(totalExpectedPendingBase, BASE_CURRENCY, 2),
      totalExpectedNetPendingLabel: formatMoney(totalExpectedNetPendingBase, BASE_CURRENCY, 2),
      hasGrossDifference: totalExpectedPendingBase !== totalExpectedNetPendingBase,
      toDisburseLabel: formatMoney(nw.unpaidDisbursementPayableBase, BASE_CURRENCY, 2),
      preDisbursedLabel: formatMoney(nw.preDisbursedAdvanceBase, BASE_CURRENCY, 2),
      hasToDisburse: nw.unpaidDisbursementPayableBase > 0n,
      hasPreDisbursed: nw.preDisbursedAdvanceBase > 0n,
    }
  }, [
    receivablesQuery.data,
    accountsQuery.data,
    contactsQuery.data,
    categoriesQuery.data,
    ratesQuery.data,
  ])

  return {
    data,
    isPending: receivablesQuery.isPending || accountsQuery.isPending,
    isError: receivablesQuery.isError || accountsQuery.isError,
    refetch: () =>
      Promise.all([receivablesQuery.refetch(), accountsQuery.refetch(), contactsQuery.refetch()]),
  }
}

export function useInvalidateReceivables() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const invalidateLedger = useInvalidateLedger()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.receivables(userId) }),
      invalidateLedger(),
    ])
}

export function useSaveReceivable() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const invalidate = useInvalidateReceivables()

  const mutation = useMutation({
    mutationFn: (draft: ReceivableDraft) => ledger.saveReceivable(draft),
    onSuccess: async () => {
      haptics.success()
      await invalidate()
    },
  })

  return {
    save: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export function useDeleteReceivable() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidate = useInvalidateReceivables()

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreReceivable(id, new Date().toISOString()),
    onSuccess: () => void invalidate(),
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteReceivable(id, new Date().toISOString()),
    onSuccess: async (ok, id) => {
      if (!ok) return
      haptics.success()
      await invalidate()
      toast.show({
        message: 'Receivable deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return {
    remove: remove.mutateAsync,
    isPending: remove.isPending,
  }
}

export function useRecordReceipt() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const invalidate = useInvalidateReceivables()

  const mutation = useMutation({
    mutationFn: (draft: ReceivableReceiptDraft) => ledger.recordReceivableReceipt(draft),
    onSuccess: async () => {
      haptics.success()
      await invalidate()
    },
  })

  return {
    record: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
    reset: mutation.reset,
  }
}

export function useDeleteReceipt() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidate = useInvalidateReceivables()

  const restore = useMutation({
    mutationFn: (groupId: string) =>
      ledger.restoreReceivableReceipt(groupId, new Date().toISOString()),
    onSuccess: () => void invalidate(),
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  const remove = useMutation({
    mutationFn: (groupId: string) =>
      ledger.deleteReceivableReceipt(groupId, new Date().toISOString()),
    onSuccess: async (ok, groupId) => {
      if (!ok) return
      haptics.success()
      await invalidate()
      toast.show({
        message: 'Receipt deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(groupId),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

export function useRecordDisbursement() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const invalidate = useInvalidateReceivables()

  const mutation = useMutation({
    mutationFn: (draft: DisbursementPayoutDraft) => ledger.recordDisbursement(draft),
    onSuccess: async () => {
      haptics.success()
      await invalidate()
    },
  })

  return {
    record: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
    reset: mutation.reset,
  }
}

export function useDeleteDisbursement() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidate = useInvalidateReceivables()

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreDisbursement(id, new Date().toISOString()),
    onSuccess: () => void invalidate(),
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteDisbursement(id, new Date().toISOString()),
    onSuccess: async (ok, id) => {
      if (!ok) return
      haptics.success()
      await invalidate()
      toast.show({
        message: 'Disbursement deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

export function useSettleVariance() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidate = useInvalidateReceivables()

  const mutation = useMutation({
    mutationFn: (params: { receivableId: string; accountId: string }) =>
      ledger.settleReceivableVariance(
        params.receivableId,
        params.accountId,
        new Date().toISOString(),
        new Date().toISOString(),
      ),
    onSuccess: async () => {
      haptics.success()
      await invalidate()
      toast.show({ message: 'Disbursement variance settled into net income' })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return {
    settle: mutation.mutateAsync,
    isPending: mutation.isPending,
  }
}

export function useDirectIncomeDisbursement() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const invalidate = useInvalidateReceivables()

  const mutation = useMutation({
    mutationFn: (draft: DirectIncomeDisbursementDraft) =>
      ledger.createDirectIncomeWithDisbursement(draft),
    onSuccess: async () => {
      haptics.success()
      await invalidate()
    },
  })

  return {
    save: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export { proRataReceiptSplit }
