import {
  BASE_CURRENCY,
  canHaveTransactionFee,
  dayKey,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatTime,
  loanFormSchema,
  parseAmount,
  parseOptionalFee,
  repaymentFormSchema,
  toTypedAmount,
  uuidv7,
  type LoanCurrency,
  type LoanDirection,
  type LoanFormValues,
  type RepaymentFormValues,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useFxRateOverride } from '../../components/fx-rate-pill'
import type { LoanRepayment } from '../../data/ledger'
import { useZodForm } from '../../lib/use-zod-form'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, useRates } from '../accounts/hooks'
import { errorMessage, UserError } from '../auth/errors'
import { useContacts } from '../contacts/hooks'
import { useInvalidateLedger } from '../transactions/hooks'
import type { LoanView } from './hooks'

const LOAN_ASSETS = new Set(['BDT', 'USD'])

/** Formats an amount for the input field (plain decimal, no symbol or commas). */
function toInputAmount(minor: bigint, scale: number): string {
  return minor <= 0n ? '' : toTypedAmount(minor, scale)
}

export function addDays(days: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d
}

export function useLoanEditor({
  loan,
  initialDirection = 'lent',
  initialContactId,
  onSaved,
}: {
  loan?: LoanView | null
  initialDirection?: LoanDirection
  initialContactId?: string
  onSaved: (loanId: string) => void
}) {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const invalidate = useInvalidateLedger()
  const accountsQuery = useAccounts()
  const contactsQuery = useContacts()
  const ratesQuery = useRates()
  const [serverError, setServerError] = useState<string | null>(null)

  const eligibleAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && LOAN_ASSETS.has(a.asset)),
    [accountsQuery.data],
  )

  const defaultAccountId = loan ? (loan.accountId ?? '') : (eligibleAccounts[0]?.id ?? '')
  const defaultAsset: LoanCurrency =
    loan?.asset === 'USD' ? 'USD' : !loan && eligibleAccounts[0]?.asset === 'USD' ? 'USD' : 'BDT'

  const form = useZodForm(loanFormSchema, {
    direction: loan?.direction ?? initialDirection,
    contactId: loan?.contactId ?? initialContactId ?? '',
    accountId: defaultAccountId,
    asset: defaultAsset,
    amount: loan ? toInputAmount(loan.principal, loan.scale) : '',
    fee: loan && loan.fee > 0n ? toInputAmount(loan.fee, loan.scale) : '0',
    openedAt: loan ? new Date(loan.openedAt) : new Date(),
    dueAt: loan?.dueAt ? new Date(loan.dueAt) : null,
    note: loan?.note ?? '',
  })

  // Fill the first eligible account once when accounts finish loading on create,
  // without overriding an explicit "None" selection afterwards.
  const accountInitialized = useRef(Boolean(loan || eligibleAccounts[0]))
  const currentAccountId = form.watch('accountId')
  const selectedAsset = form.watch('asset')
  const direction = form.watch('direction')
  useEffect(() => {
    if (accountInitialized.current || !eligibleAccounts[0]) return
    accountInitialized.current = true
    form.setValue('accountId', eligibleAccounts[0].id)
    form.setValue('asset', eligibleAccounts[0].asset === 'USD' ? 'USD' : 'BDT')
  }, [eligibleAccounts, form])

  const isNoAccount = currentAccountId === ''
  const selectedAccount = eligibleAccounts.find((a) => a.id === currentAccountId) ?? null
  const canHaveFee = canHaveTransactionFee(selectedAccount?.type, direction === 'lent')

  useEffect(() => {
    if (canHaveFee) return
    if (form.getValues('fee') !== '0') {
      form.setValue('fee', '0', { shouldValidate: false })
    }
    form.clearErrors('fee')
  }, [canHaveFee, form])

  const currencyCode: LoanCurrency =
    selectedAccount?.asset === 'USD' ? 'USD' : selectedAccount ? 'BDT' : selectedAsset
  const scale =
    selectedAccount?.scale ??
    (currencyCode === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale)
  const fx = useFxRateOverride({
    asset: currencyCode,
    liveRate:
      isNoAccount || currencyCode === BASE_CURRENCY ? null : (ratesQuery.data?.usdBdt ?? null),
  })
  const parsedAmount = parseAmount(form.watch('amount') || '', scale)

  const pickAccount = (id: string) => {
    accountInitialized.current = true
    form.setValue('accountId', id, { shouldValidate: true })
    const picked = eligibleAccounts.find((a) => a.id === id)
    if (picked) {
      form.setValue('asset', picked.asset === 'USD' ? 'USD' : 'BDT', { shouldValidate: true })
    }
  }

  const mutation = useMutation({
    mutationFn: async (values: LoanFormValues) => {
      const principal = parseAmount(values.amount, scale)
      if (principal === null || principal <= 0n) throw new UserError('Enter a valid amount.')
      const fee = canHaveFee ? parseOptionalFee(values.fee, scale) : 0n
      if (fee === null) throw new UserError(`Use at most ${scale} decimal places for fee.`)

      const id = loan?.id ?? uuidv7(randomBytes(10))
      const txId = uuidv7(randomBytes(10))
      const feeId = uuidv7(randomBytes(10))
      const accountId = values.accountId || null
      const asset: LoanCurrency =
        selectedAccount?.asset === 'USD' ? 'USD' : selectedAccount ? 'BDT' : values.asset
      const rateToBase =
        !accountId || asset === BASE_CURRENCY
          ? null
          : (fx.rateForSubmit ?? ratesQuery.data?.usdBdt ?? null)

      await ledger.saveLoan({
        id,
        txId,
        contactId: values.contactId,
        direction: values.direction,
        accountId,
        asset,
        principal,
        fee,
        feeId,
        openedAt: values.openedAt.toISOString(),
        dueAt: values.dueAt ? values.dueAt.toISOString() : null,
        note: values.note,
        rateToBase,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      })
      return id
    },
    onSuccess: async (id) => {
      haptics.success()
      setServerError(null)
      await invalidate()
      onSaved(id)
    },
    onError: (err) => setServerError(errorMessage(err)),
  })

  const openedAt = form.watch('openedAt')
  const dueAt = form.watch('dueAt')

  return {
    form,
    accounts: eligibleAccounts,
    contacts: contactsQuery.data?.live ?? [],
    selectedAccount,
    isNoAccount,
    pickAccount,
    canHaveFee,
    currencyCode,
    currencySymbol: currencyCode === 'USD' ? '$' : '৳',
    scale,
    parsedAmount,
    fx,
    openedDisplay: `${formatDayHeading(dayKey(openedAt))}, ${formatTime(openedAt)}`,
    dueDisplay: dueAt ? formatDayHeading(dayKey(dueAt)) : 'No due date',
    isLoading: accountsQuery.isPending || contactsQuery.isPending,
    isSubmitting: mutation.isPending,
    error: serverError,
    submit: () => void form.handleSubmit((values) => mutation.mutate(values))(),
  }
}

export type RepaymentQuickPreset = {
  label: string
  amount: bigint
  input: string
}

export function useRepaymentEditor({
  loan,
  repayment,
  prefillAmount,
  onSaved,
}: {
  loan: LoanView
  repayment?: LoanRepayment | null
  prefillAmount?: bigint | null
  onSaved: () => void
}) {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const invalidate = useInvalidateLedger()
  const accountsQuery = useAccounts()
  const ratesQuery = useRates()
  const [serverError, setServerError] = useState<string | null>(null)

  // Repayments must match the loan's asset (decision 2026-11-22).
  const matchingAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && a.asset === loan.asset),
    [accountsQuery.data, loan.asset],
  )

  const defaultAccountId =
    repayment?.accountId ??
    matchingAccounts.find((a) => a.id === loan.accountId)?.id ??
    matchingAccounts[0]?.id ??
    ''

  const form = useZodForm(repaymentFormSchema, {
    accountId: defaultAccountId,
    amount: repayment
      ? toInputAmount(repayment.amount, loan.scale)
      : prefillAmount && prefillAmount > 0n
        ? toInputAmount(prefillAmount, loan.scale)
        : '',
    fee: repayment && repayment.fee > 0n ? toInputAmount(repayment.fee, loan.scale) : '0',
    occurredAt: repayment ? new Date(repayment.occurredAt) : new Date(),
    note: repayment?.note ?? '',
  })

  const selectedAccountId = form.watch('accountId')
  const selectedAccount = matchingAccounts.find((a) => a.id === selectedAccountId) ?? null
  const canHaveFee = canHaveTransactionFee(selectedAccount?.type, loan.direction === 'borrowed')

  useEffect(() => {
    if (canHaveFee) return
    if (form.getValues('fee') !== '0') {
      form.setValue('fee', '0', { shouldValidate: false })
    }
    form.clearErrors('fee')
  }, [canHaveFee, form])

  const presets = useMemo<RepaymentQuickPreset[]>(() => {
    if (repayment || loan.remaining <= 0n) return []
    const items: RepaymentQuickPreset[] = []
    const q25 = loan.remaining / 4n
    const q50 = loan.remaining / 2n
    if (q25 > 0n && q25 !== loan.remaining) {
      items.push({ label: '25%', amount: q25, input: toInputAmount(q25, loan.scale) })
    }
    if (q50 > 0n && q50 !== loan.remaining && q50 !== q25) {
      items.push({ label: '50%', amount: q50, input: toInputAmount(q50, loan.scale) })
    }
    items.push({
      label: 'Full',
      amount: loan.remaining,
      input: toInputAmount(loan.remaining, loan.scale),
    })
    return items
  }, [loan.remaining, loan.scale, repayment])

  const fx = useFxRateOverride({
    asset: loan.asset,
    liveRate: loan.asset === BASE_CURRENCY ? null : (ratesQuery.data?.usdBdt ?? null),
  })
  const parsedAmount = parseAmount(form.watch('amount') || '', loan.scale)

  const mutation = useMutation({
    mutationFn: async (values: RepaymentFormValues) => {
      const amount = parseAmount(values.amount, loan.scale)
      if (amount === null || amount <= 0n) throw new UserError('Enter a valid amount.')
      const fee = canHaveFee ? parseOptionalFee(values.fee, loan.scale) : 0n
      if (fee === null) throw new UserError(`Use at most ${loan.scale} decimal places for fee.`)

      const id = repayment?.id ?? uuidv7(randomBytes(10))
      const feeId = uuidv7(randomBytes(10))
      const rateToBase =
        loan.asset === BASE_CURRENCY ? null : (fx.rateForSubmit ?? ratesQuery.data?.usdBdt ?? null)

      await ledger.saveRepayment({
        id,
        loanId: loan.id,
        accountId: values.accountId,
        amount,
        fee,
        feeId,
        occurredAt: values.occurredAt.toISOString(),
        note: values.note,
        rateToBase,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      })
    },
    onSuccess: async () => {
      haptics.success()
      setServerError(null)
      await invalidate()
      onSaved()
    },
    onError: (err) => setServerError(errorMessage(err)),
  })

  const occurredAt = form.watch('occurredAt')

  return {
    form,
    accounts: matchingAccounts,
    canHaveFee,
    presets,
    currencySymbol: loan.asset === 'USD' ? '$' : '৳',
    parsedAmount,
    fx,
    dateDisplay: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    isSubmitting: mutation.isPending,
    error: serverError,
    submit: () => void form.handleSubmit((values) => mutation.mutate(values))(),
    resetFor: (target?: LoanRepayment | null, prefill?: bigint | null) => {
      setServerError(null)
      form.reset({
        accountId:
          target?.accountId ??
          matchingAccounts.find((a) => a.id === loan.accountId)?.id ??
          matchingAccounts[0]?.id ??
          '',
        amount: target
          ? toInputAmount(target.amount, loan.scale)
          : prefill && prefill > 0n
            ? toInputAmount(prefill, loan.scale)
            : '',
        fee: target && target.fee > 0n ? toInputAmount(target.fee, loan.scale) : '0',
        occurredAt: target ? new Date(target.occurredAt) : new Date(),
        note: target?.note ?? '',
      })
    },
  }
}
