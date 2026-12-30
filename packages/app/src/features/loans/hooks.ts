import {
  BASE_CURRENCY,
  dayKey,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatRate,
  loanDueState,
  loanNetWorthTotals,
  resolveLoanFxRate,
  summarizeLoan,
  uuidv7,
  type LoanDirection,
  type LoanDueState,
  type LoanStatus,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { Loan, LoanRepayment, LoanWriteOff } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'

/** All live loans with their repayments, newest opened first (F28, F29). */
export function useLoansQuery() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.loans(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listLoans(),
  })
}

export type RepaymentView = LoanRepayment & {
  accountName: string
  amountLabel: string
  /** Formatted credit in the loan's currency when repayment used a different currency, else null. */
  loanAmountLabel: string | null
  feeLabel: string | null
  dateLabel: string
}

export type LoanWriteOffView = LoanWriteOff & {
  amountLabel: string
  dateLabel: string
  kindLabel: string
}

export type LoanView = Loan & {
  contactName: string
  contactDeleted: boolean
  accountName: string
  scale: number
  repaid: bigint
  writtenOff: bigint
  remaining: bigint
  overpaid: bigint
  progress: number
  status: LoanStatus
  dueState: LoanDueState
  dueDaysDelta: number | null
  dueLabel: string | null
  openedLabel: string
  principalLabel: string
  feeLabel: string | null
  repaidLabel: string
  writtenOffLabel: string | null
  remainingLabel: string
  overpaidLabel: string | null
  /** BDT equivalent of remaining balance for USD loans once FX is cached. */
  remainingBaseLabel: string | null
  /** Saved exchange rate label, e.g. "1 USD = ৳133.00" (F35). */
  rateLabel: string | null
  repaymentViews: RepaymentView[]
  writeOffViews: LoanWriteOffView[]
}

export function formatDueLabel(
  dueAt: string | null,
  state: LoanDueState,
  daysDelta: number | null,
): string | null {
  if (!dueAt) return null
  if (state === 'none') return `Due ${formatDayHeading(dayKey(dueAt))}`
  if (state === 'due_today') return 'Due today'
  if (state === 'overdue' && daysDelta !== null) {
    const days = Math.abs(daysDelta)
    return days === 1 ? '1 day overdue' : `${days} days overdue`
  }
  if (state === 'due_soon' && daysDelta !== null) {
    return daysDelta === 1 ? 'Due tomorrow' : `Due in ${daysDelta} days`
  }
  return `Due ${formatDayHeading(dayKey(dueAt))}`
}

function accountScale(asset: string, accounts: readonly Account[]): number {
  const match = accounts.find((a) => a.asset === asset)
  if (match) return match.scale
  return asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
}

/** Loans enriched with derived status, due state, contact/account names and formatted money. */
export function useLoans() {
  const loansQuery = useLoansQuery()
  const accountsQuery = useAccounts()
  const ratesQuery = useRates()
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listContacts(),
  })

  const data = useMemo(() => {
    if (!loansQuery.data) return null
    const accounts = accountsQuery.data ?? []
    const contacts = contactsQuery.data ?? []
    const rates = ratesQuery.data ?? { usdBdt: null, pricesUsdt: {} }
    const contactById = new Map(contacts.map((c) => [c.id, c]))
    const accountById = new Map(accounts.map((a) => [a.id, a]))
    const today = dayKey(new Date())

    const items: LoanView[] = loansQuery.data.map((loan) => {
      const contact = contactById.get(loan.contactId)
      const account = loan.accountId ? accountById.get(loan.accountId) : undefined
      const scale = accountScale(loan.asset, accounts)
      const summary = summarizeLoan(
        loan.principal,
        loan.repayments.map((r) => r.loanAmount),
        loan.writeOffs.map((w) => w.loanAmount),
      )
      const due = loanDueState(loan.dueAt, summary.status, today)
      const singleValuation =
        loan.asset !== BASE_CURRENCY && summary.remaining > 0n
          ? loanNetWorthTotals(
              [
                {
                  direction: loan.direction,
                  asset: loan.asset,
                  remaining: summary.remaining,
                  rateToBase: loan.rateToBase,
                },
              ],
              rates,
            )
          : null
      const remainingBase =
        singleValuation && singleValuation.missingRates.length === 0
          ? loan.direction === 'lent'
            ? singleValuation.receivablesBase
            : singleValuation.payablesBase
          : null

      return {
        ...loan,
        contactName: contact?.name ?? 'Unknown contact',
        contactDeleted: contact?.deleted ?? false,
        accountName: loan.accountId === null ? 'No account' : (account?.name ?? 'Deleted account'),
        scale,
        ...summary,
        dueState: due.state,
        dueDaysDelta: due.daysDelta,
        dueLabel: formatDueLabel(loan.dueAt, due.state, due.daysDelta),
        openedLabel: formatDayHeading(dayKey(loan.openedAt)),
        principalLabel: formatMoney(loan.principal, loan.asset, scale),
        feeLabel: loan.fee > 0n ? formatMoney(loan.fee, loan.asset, scale) : null,
        repaidLabel: formatMoney(summary.repaid, loan.asset, scale),
        writtenOffLabel:
          summary.writtenOff > 0n ? formatMoney(summary.writtenOff, loan.asset, scale) : null,
        remainingLabel: formatMoney(summary.remaining, loan.asset, scale),
        overpaidLabel:
          summary.overpaid > 0n ? formatMoney(summary.overpaid, loan.asset, scale) : null,
        remainingBaseLabel:
          remainingBase !== null
            ? `≈ ${formatMoney(remainingBase, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
            : null,
        rateLabel:
          loan.asset !== BASE_CURRENCY && loan.rateToBase
            ? `1 ${loan.asset} = ৳${formatRate(loan.rateToBase, 2)}`
            : null,
        repaymentViews: loan.repayments.map((r) => {
          const rScale = accountScale(r.asset, accounts)
          return {
            ...r,
            accountName: accountById.get(r.accountId)?.name ?? 'Deleted account',
            amountLabel: formatMoney(r.amount, r.asset, rScale),
            loanAmountLabel:
              r.asset !== loan.asset ? formatMoney(r.loanAmount, loan.asset, scale) : null,
            feeLabel: r.fee > 0n ? formatMoney(r.fee, r.asset, rScale) : null,
            dateLabel: formatDayHeading(dayKey(r.occurredAt)),
          }
        }),
        writeOffViews: loan.writeOffs.map((w) => {
          const wScale = accountScale(w.asset, accounts)
          return {
            ...w,
            amountLabel: formatMoney(w.amount, w.asset, wScale),
            dateLabel: formatDayHeading(dayKey(w.occurredAt)),
            kindLabel: w.kind === 'loan_writeoff_expense' ? 'Loan Expense' : 'Loan Income',
          }
        }),
      }
    })

    const totals = loanNetWorthTotals(
      items.map((l) => ({
        direction: l.direction,
        asset: l.asset,
        remaining: l.remaining,
        rateToBase: l.rateToBase,
      })),
      rates,
    )

    const lentOpenCount = items.filter(
      (l) => l.direction === 'lent' && l.status !== 'settled',
    ).length
    const borrowedOpenCount = items.filter(
      (l) => l.direction === 'borrowed' && l.status !== 'settled',
    ).length
    const overdueCount = items.filter(
      (l) => l.dueState === 'overdue' || l.dueState === 'due_today',
    ).length

    return {
      items,
      byId: new Map(items.map((l) => [l.id, l])),
      receivablesBase: totals.receivablesBase,
      payablesBase: totals.payablesBase,
      missingRates: totals.missingRates,
      receivablesLabel: formatMoney(
        totals.receivablesBase,
        BASE_CURRENCY,
        FIAT_CURRENCIES.BDT.scale,
      ),
      payablesLabel: formatMoney(totals.payablesBase, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale),
      lentOpenCount,
      borrowedOpenCount,
      overdueCount,
    }
  }, [loansQuery.data, accountsQuery.data, contactsQuery.data, ratesQuery.data])

  return {
    data,
    isPending: loansQuery.isPending || accountsQuery.isPending || contactsQuery.isPending,
    isError: loansQuery.isError || accountsQuery.isError || contactsQuery.isError,
    refetch: () =>
      Promise.all([
        loansQuery.refetch(),
        accountsQuery.refetch(),
        contactsQuery.refetch(),
        ratesQuery.refetch(),
      ]),
  }
}

/** Soft-deletes a loan together with all its repayments, with an Undo toast (F28, F29). */
export function useDeleteLoan() {
  const ledger = useLedger()
  const invalidate = useInvalidateLedger()
  const toast = useToast()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreLoan(id, new Date().toISOString()),
    onSuccess: () => haptics.success(),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteLoan(id, new Date().toISOString()),
    onMutate: async (id) => {
      const key = queryKeys.loans(userId)
      await queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData<Loan[]>(key, (rows) => rows?.filter((r) => r.id !== id))
    },
    onSuccess: (_deleted, id) => {
      haptics.tap()
      toast.show({
        message: 'Loan deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

/** Soft-deletes one repayment with an Undo toast (F29). */
export function useDeleteRepayment() {
  const ledger = useLedger()
  const invalidate = useInvalidateLedger()
  const toast = useToast()
  const haptics = useHaptics()

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreRepayment(id, new Date().toISOString()),
    onSuccess: () => haptics.success(),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteRepayment(id, new Date().toISOString()),
    onSuccess: (_deleted, id) => {
      haptics.tap()
      toast.show({
        message: 'Repayment deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

/** Closes a loan by marking its remaining balance as Loan Expense (lent) or Loan Income (borrowed). */
export function useWriteOffLoanRemaining() {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const invalidate = useInvalidateLedger()
  const toast = useToast()
  const haptics = useHaptics()

  const mutation = useMutation({
    mutationFn: async (input: {
      loanId: string
      accountId: string | null
      direction: LoanDirection
      shortfallLabel: string
      occurredAt?: string
      note?: string | null
      rateToBase?: string | null
      source?: 'manual' | 'sms'
    }) => {
      const ok = await ledger.writeOffLoanRemaining({
        id: uuidv7(randomBytes(10)),
        loanId: input.loanId,
        accountId: input.accountId,
        occurredAt: input.occurredAt ?? new Date().toISOString(),
        note: input.note ?? null,
        rateToBase: input.rateToBase ?? null,
        source: input.source ?? 'manual',
        updatedAt: new Date().toISOString(),
      })
      return { ok, direction: input.direction, shortfallLabel: input.shortfallLabel }
    },
    onSuccess: async (res) => {
      if (!res.ok) return
      haptics.success()
      await invalidate()
      const kindLabel = res.direction === 'lent' ? 'Loan Expense' : 'Loan Income'
      toast.show({ message: `Loan closed · ${res.shortfallLabel} marked as ${kindLabel}` })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })

  return { writeOff: mutation.mutateAsync, isPending: mutation.isPending }
}

export type LoanFilterKind = 'all' | LoanDirection | 'settled'

export type ContactLoanGroup = {
  /** Unique key: `${contactId}:${direction}:${asset}` */
  key: string
  contactId: string
  contactName: string
  direction: LoanDirection
  asset: string
  scale: number
  loans: LoanView[]
  openCount: number
  totalRemaining: bigint
  totalRemainingLabel: string
  rateToBase: string | null
  subtitle: string
}

/**
 * Groups open loans by person and currency (`contactId:direction:asset`), summing
 * remaining balances and sorting largest remaining first, then alphabetically by contact name.
 */
export function groupOpenLoansByContact(loans: readonly LoanView[]): ContactLoanGroup[] {
  const byKey = new Map<string, LoanView[]>()
  for (const loan of loans) {
    if (loan.status === 'settled' || loan.remaining <= 0n) continue
    const key = `${loan.contactId}:${loan.direction}:${loan.asset}`
    const list = byKey.get(key)
    if (list) list.push(loan)
    else byKey.set(key, [loan])
  }

  const groups: ContactLoanGroup[] = []
  for (const [key, list] of byKey) {
    const first = list[0]!
    let totalRemaining = 0n
    for (const loan of list) totalRemaining += loan.remaining
    const openCount = list.length
    const subtitle =
      openCount === 1
        ? first.note
          ? `${first.openedLabel} · ${first.note}`
          : first.openedLabel
        : `${openCount} open loans`

    groups.push({
      key,
      contactId: first.contactId,
      contactName: first.contactName,
      direction: first.direction,
      asset: first.asset,
      scale: first.scale,
      loans: list,
      openCount,
      totalRemaining,
      totalRemainingLabel: formatMoney(totalRemaining, first.asset, first.scale),
      rateToBase: resolveLoanFxRate(list, null),
      subtitle,
    })
  }

  groups.sort((a, b) => {
    if (a.totalRemaining !== b.totalRemaining) {
      return a.totalRemaining > b.totalRemaining ? -1 : 1
    }
    return a.contactName.localeCompare(b.contactName)
  })

  return groups
}
