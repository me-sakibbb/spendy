import { dayKey, FIAT_CURRENCIES, formatDayHeading, formatMoney, summarizeLoan } from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { SplitExpenseDraft } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useHaptics, useLedger } from '../../provider/services'
import { useAccounts, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories } from '../categories/hooks'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'

function assetScale(asset: string, accounts: readonly Account[]): number {
  const match = accounts.find((a) => a.asset === asset)
  if (match) return match.scale
  return asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
}

export function useSplitExpense(id: string | undefined) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()

  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listContacts(),
  })

  const splitQuery = useQuery({
    queryKey: queryKeys.splitExpense(userId, id),
    enabled: Boolean(userId && id),
    queryFn: () => ledger.getSplitExpense(id!),
  })

  const data = useMemo(() => {
    const split = splitQuery.data
    if (!split) return null
    const accounts = accountsQuery.data ?? []
    const contacts = contactsQuery.data ?? []
    const scale = assetScale(split.asset, accounts)
    const fmt = (amt: bigint) => formatMoney(amt, split.asset, scale)
    const contactById = new Map(contacts.map((c) => [c.id, c]))
    const account = accounts.find((a) => a.id === split.accountId)
    const category = categoriesQuery.data?.byId.get(split.categoryId)

    let friendsTotal = 0n
    let collectedTotal = 0n
    let remainingTotal = 0n

    const participantLoans = split.loans.map((loan) => {
      const summary = summarizeLoan(
        loan.principal,
        loan.repayments.map((r) => r.loanAmount),
        loan.writeOffs.map((w) => w.loanAmount),
      )
      friendsTotal += loan.principal
      collectedTotal += summary.repaid
      remainingTotal += summary.remaining
      const contact = contactById.get(loan.contactId)
      return {
        ...loan,
        contactName: contact?.name ?? 'Deleted contact',
        scale,
        ...summary,
        principalLabel: fmt(loan.principal),
        repaidLabel: fmt(summary.repaid),
        remainingLabel: fmt(summary.remaining),
      }
    })

    return {
      ...split,
      scale,
      accountName: account?.name ?? 'Deleted account',
      categoryName: category?.name ?? 'Expense',
      categoryIcon: category?.icon ?? 'receipt',
      categoryColor: category?.color ?? '#3DDC97',
      occurredLabel: formatDayHeading(dayKey(split.occurredAt)),
      dueLabel: split.dueAt ? formatDayHeading(dayKey(split.dueAt)) : null,
      totalLabel: fmt(split.totalAmount),
      myShareLabel: fmt(split.myShare),
      friendsTotal,
      friendsTotalLabel: fmt(friendsTotal),
      collectedTotal,
      collectedLabel: fmt(collectedTotal),
      remainingTotal,
      remainingLabel: fmt(remainingTotal),
      participantLoans,
    }
  }, [splitQuery.data, accountsQuery.data, contactsQuery.data, categoriesQuery.data])

  return {
    data,
    isPending: splitQuery.isPending,
    isError: splitQuery.isError,
    refetch: () => Promise.all([splitQuery.refetch(), contactsQuery.refetch()]),
  }
}

export function useSaveSplitExpense() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const invalidateLedger = useInvalidateLedger()

  const mutation = useMutation({
    mutationFn: (draft: SplitExpenseDraft) => ledger.saveSplitExpense(draft),
    onSuccess: async () => {
      haptics.success()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.splitExpenses(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
        invalidateLedger(),
      ])
    },
  })

  return {
    save: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export function useDeleteSplitExpense() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const invalidateLedger = useInvalidateLedger()

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.splitExpenses(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
      invalidateLedger(),
    ])

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreSplitExpense(id, new Date().toISOString()),
    onSuccess: () => void invalidateAll(),
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteSplitExpense(id, new Date().toISOString()),
    onSuccess: async (ok, id) => {
      if (!ok) return
      haptics.success()
      await invalidateAll()
      toast.show({
        message: 'Split bill deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}
