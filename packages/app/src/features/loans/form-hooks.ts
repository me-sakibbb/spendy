import {
  allocateCrossCurrencyContactRepayment,
  BASE_CURRENCY,
  canHaveTransactionFee,
  convertLoanAmount,
  dayKey,
  evaluateCloseLoanPrompt,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatTime,
  impliedRate,
  loanFormSchema,
  parseAmount,
  parseOptionalFee,
  repaymentFormSchema,
  resolveLoanFxRate,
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
import { useAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage, UserError } from '../auth/errors'
import { useContacts } from '../contacts/hooks'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'
import { useWriteOffLoanRemaining, type LoanView } from './hooks'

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
    initialRate: loan && loan.asset === currencyCode ? loan.rateToBase : null,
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
    submit: () =>
      void form.handleSubmit((values) => {
        if (!fx.validateDraft()) return
        mutation.mutate(values)
      })(),
  }
}

export type RepaymentQuickPreset = {
  label: string
  amount: bigint
  input: string
}

function buildRepaymentPresets(remaining: bigint, scale: number): RepaymentQuickPreset[] {
  if (remaining <= 0n) return []
  const items: RepaymentQuickPreset[] = []
  const q25 = remaining / 4n
  const q50 = remaining / 2n
  if (q25 > 0n && q25 !== remaining) {
    items.push({ label: '25%', amount: q25, input: toInputAmount(q25, scale) })
  }
  if (q50 > 0n && q50 !== remaining && q50 !== q25) {
    items.push({ label: '50%', amount: q50, input: toInputAmount(q50, scale) })
  }
  items.push({
    label: 'Full',
    amount: remaining,
    input: toInputAmount(remaining, scale),
  })
  return items
}

function defaultContactDirection(openLoans: readonly LoanView[], netBase: bigint): LoanDirection {
  const hasLent = openLoans.some((l) => l.direction === 'lent' && l.remaining > 0n)
  const hasBorrowed = openLoans.some((l) => l.direction === 'borrowed' && l.remaining > 0n)
  if (hasLent && !hasBorrowed) return 'lent'
  if (hasBorrowed && !hasLent) return 'borrowed'
  return netBase < 0n ? 'borrowed' : 'lent'
}

function assetsForDirection(
  openLoans: readonly LoanView[],
  direction: LoanDirection,
): LoanCurrency[] {
  const list = openLoans.filter((l) => l.direction === direction && l.remaining > 0n)
  const out: LoanCurrency[] = []
  if (list.some((l) => l.asset === 'BDT')) out.push('BDT')
  if (list.some((l) => l.asset === 'USD')) out.push('USD')
  return out
}

function pickDefaultAccountId(
  bucketLoans: readonly LoanView[],
  matchingAccounts: readonly Account[],
): string {
  for (const loan of bucketLoans) {
    if (loan.accountId && matchingAccounts.some((a) => a.id === loan.accountId)) {
      return loan.accountId
    }
  }
  return matchingAccounts[0]?.id ?? ''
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
  const toast = useToast()
  const invalidate = useInvalidateLedger()
  const { writeOff } = useWriteOffLoanRemaining()
  const accountsQuery = useAccounts()
  const ratesQuery = useRates()
  const [serverError, setServerError] = useState<string | null>(null)
  const [pendingClose, setPendingClose] = useState<{
    values: RepaymentFormValues
    shortfallLabel: string
  } | null>(null)

  // Repayments can use any active BDT or USD account (cross-currency converts via FX rate).
  const matchingAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && LOAN_ASSETS.has(a.asset)),
    [accountsQuery.data],
  )

  const defaultAccountId =
    repayment?.accountId ??
    matchingAccounts.find((a) => a.id === loan.accountId)?.id ??
    matchingAccounts.find((a) => a.asset === loan.asset)?.id ??
    matchingAccounts[0]?.id ??
    ''

  const initialAccountScale =
    matchingAccounts.find((a) => a.id === defaultAccountId)?.scale ?? loan.scale

  const form = useZodForm(repaymentFormSchema, {
    accountId: defaultAccountId,
    amount: repayment
      ? toInputAmount(repayment.amount, initialAccountScale)
      : prefillAmount && prefillAmount > 0n
        ? toInputAmount(prefillAmount, loan.scale)
        : '',
    fee: repayment && repayment.fee > 0n ? toInputAmount(repayment.fee, initialAccountScale) : '0',
    occurredAt: repayment ? new Date(repayment.occurredAt) : new Date(),
    note: repayment?.note ?? '',
  })

  const selectedAccountId = form.watch('accountId')
  const selectedAccount = matchingAccounts.find((a) => a.id === selectedAccountId) ?? null
  const accountAsset = selectedAccount?.asset ?? loan.asset
  const accountScale = selectedAccount?.scale ?? loan.scale
  const isCrossCurrency = accountAsset !== loan.asset
  const needsFx = isCrossCurrency || loan.asset !== BASE_CURRENCY
  const canHaveFee = canHaveTransactionFee(selectedAccount?.type, loan.direction === 'borrowed')

  useEffect(() => {
    if (canHaveFee) return
    if (form.getValues('fee') !== '0') {
      form.setValue('fee', '0', { shouldValidate: false })
    }
    form.clearErrors('fee')
  }, [canHaveFee, form])

  const initialFxRate = useMemo(() => {
    if (repayment) {
      if (repayment.asset === 'BDT' && loan.asset === 'USD') {
        return (
          impliedRate(repayment.loanAmount, loan.scale, repayment.amount, accountScale) ??
          loan.rateToBase
        )
      }
      if (repayment.asset === 'USD') return repayment.rateToBase
    }
    return loan.rateToBase
  }, [repayment, loan.asset, loan.scale, loan.rateToBase, accountScale])

  const fx = useFxRateOverride({
    asset: needsFx ? 'USD' : BASE_CURRENCY,
    liveRate: needsFx ? (ratesQuery.data?.usdBdt ?? null) : null,
    initialRate: initialFxRate,
  })
  const parsedAmount = parseAmount(form.watch('amount') || '', accountScale)
  const loanCreditAmount =
    parsedAmount !== null
      ? isCrossCurrency
        ? convertLoanAmount(parsedAmount, accountAsset, loan.asset, fx.effectiveRate)
        : parsedAmount
      : null
  const loanCreditLabel =
    isCrossCurrency && loanCreditAmount && loanCreditAmount > 0n
      ? formatMoney(loanCreditAmount, loan.asset, loan.scale)
      : null

  const convertedRemaining = isCrossCurrency
    ? convertLoanAmount(loan.remaining, loan.asset, accountAsset, fx.effectiveRate)
    : loan.remaining
  const fullPresetLabel = formatMoney(
    convertedRemaining ?? loan.remaining,
    accountAsset,
    accountScale,
  )
  const presets = useMemo<RepaymentQuickPreset[]>(
    () => (repayment ? [] : buildRepaymentPresets(convertedRemaining ?? 0n, accountScale)),
    [convertedRemaining, accountScale, repayment],
  )

  const mutation = useMutation({
    mutationFn: async ({
      values,
      closeLoan,
    }: {
      values: RepaymentFormValues
      closeLoan: boolean
    }) => {
      const amount = parseAmount(values.amount, accountScale)
      if (amount === null || amount <= 0n) throw new UserError('Enter a valid amount.')
      const fee = canHaveFee ? parseOptionalFee(values.fee, accountScale) : 0n
      if (fee === null) throw new UserError(`Use at most ${accountScale} decimal places for fee.`)

      const id = repayment?.id ?? uuidv7(randomBytes(10))
      const feeId = uuidv7(randomBytes(10))
      const rateToBase = needsFx ? (fx.rateForSubmit ?? ratesQuery.data?.usdBdt ?? null) : null
      const effectiveFx = fx.effectiveRate ?? ratesQuery.data?.usdBdt ?? null
      const loanAmount = isCrossCurrency
        ? convertLoanAmount(amount, accountAsset, loan.asset, effectiveFx)
        : null
      if (isCrossCurrency && (!loanAmount || loanAmount <= 0n)) {
        throw new UserError('Enter a valid USD/BDT exchange rate.')
      }
      const occurredAt = values.occurredAt.toISOString()

      await ledger.saveRepayment({
        id,
        loanId: loan.id,
        accountId: values.accountId,
        amount,
        loanAmount,
        fee,
        feeId,
        occurredAt,
        note: values.note,
        rateToBase,
        source: 'manual',
        updatedAt: new Date().toISOString(),
        closeLoan,
        writeOffId: closeLoan ? uuidv7(randomBytes(10)) : undefined,
      })

      return {
        loanAmount: loanAmount ?? amount,
        closeLoan,
        accountId: values.accountId,
        occurredAt,
        note: values.note.trim() || null,
        rateToBase,
      }
    },
    onSuccess: async (res) => {
      haptics.success()
      setServerError(null)
      await invalidate()
      if (!repayment && !res.closeLoan) {
        const evalRes = evaluateCloseLoanPrompt(loan.remaining, res.loanAmount, loan.direction)
        if (evalRes.shouldAlertForgiven) {
          const shortfallLabel = formatMoney(evalRes.shortfall, loan.asset, loan.scale)
          toast.show({
            message: `${shortfallLabel} left on this loan`,
            actionLabel: 'Mark as Loan Income',
            onAction: () =>
              void writeOff({
                loanId: loan.id,
                accountId: res.accountId,
                direction: loan.direction,
                shortfallLabel,
                occurredAt: res.occurredAt,
                note: res.note,
                rateToBase: res.rateToBase,
              }),
          })
        }
      }
      onSaved()
    },
    onError: (err) => setServerError(errorMessage(err)),
  })

  const submit = form.handleSubmit((values) => {
    if (!fx.validateDraft()) return
    if (isCrossCurrency && !fx.effectiveRate) {
      setServerError('Enter a valid USD/BDT exchange rate.')
      return
    }
    if (!repayment) {
      const amount = parseAmount(values.amount, accountScale)
      const credit =
        amount !== null && amount > 0n
          ? isCrossCurrency
            ? convertLoanAmount(amount, accountAsset, loan.asset, fx.effectiveRate)
            : amount
          : null
      if (credit !== null && credit > 0n) {
        const evalRes = evaluateCloseLoanPrompt(loan.remaining, credit, loan.direction)
        if (evalRes.shouldPromptClose) {
          setPendingClose({
            values,
            shortfallLabel: formatMoney(evalRes.shortfall, loan.asset, loan.scale),
          })
          return
        }
      }
    }
    mutation.mutate({ values, closeLoan: false })
  })

  const occurredAt = form.watch('occurredAt')

  return {
    form,
    accounts: matchingAccounts,
    accountAsset,
    accountScale,
    isCrossCurrency,
    loanCreditLabel,
    fullPresetLabel,
    canHaveFee,
    presets,
    currencySymbol: accountAsset === 'USD' ? '$' : '৳',
    parsedAmount,
    fx,
    dateDisplay: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    isSubmitting: mutation.isPending,
    error: serverError,
    pendingClose,
    confirmCloseLoan: () => {
      if (!pendingClose) return
      const next = pendingClose.values
      setPendingClose(null)
      mutation.mutate({ values: next, closeLoan: true })
    },
    confirmKeepOpen: () => {
      if (!pendingClose) return
      const next = pendingClose.values
      setPendingClose(null)
      mutation.mutate({ values: next, closeLoan: false })
    },
    submit: () => void submit(),
    resetFor: (target?: LoanRepayment | null, prefill?: bigint | null) => {
      setServerError(null)
      setPendingClose(null)
      const targetAccountId =
        target?.accountId ??
        matchingAccounts.find((a) => a.id === loan.accountId)?.id ??
        matchingAccounts.find((a) => a.asset === loan.asset)?.id ??
        matchingAccounts[0]?.id ??
        ''
      const targetScale =
        matchingAccounts.find((a) => a.id === targetAccountId)?.scale ?? loan.scale
      form.reset({
        accountId: targetAccountId,
        amount: target
          ? toInputAmount(target.amount, targetScale)
          : prefill && prefill > 0n
            ? toInputAmount(prefill, loan.scale)
            : '',
        fee: target && target.fee > 0n ? toInputAmount(target.fee, targetScale) : '0',
        occurredAt: target ? new Date(target.occurredAt) : new Date(),
        note: target?.note ?? '',
      })
    },
  }
}

export type ContactAllocationView = {
  loanId: string
  loanLabel: string
  amountLabel: string
  settles: boolean
}

/** Records a partial or full FIFO payment across a person's open loans (F27, F29). */
export function useContactRepaymentEditor({
  openLoans,
  netBase,
  onSaved,
}: {
  openLoans: readonly LoanView[]
  netBase: bigint
  onSaved: () => void
}) {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidate = useInvalidateLedger()
  const { writeOff } = useWriteOffLoanRemaining()
  const accountsQuery = useAccounts()
  const ratesQuery = useRates()
  const [serverError, setServerError] = useState<string | null>(null)
  const [pendingClose, setPendingClose] = useState<{
    values: RepaymentFormValues
    shortfallLabel: string
  } | null>(null)

  const hasLent = useMemo(
    () => openLoans.some((l) => l.direction === 'lent' && l.remaining > 0n),
    [openLoans],
  )
  const hasBorrowed = useMemo(
    () => openLoans.some((l) => l.direction === 'borrowed' && l.remaining > 0n),
    [openLoans],
  )

  const [directionState, setDirectionState] = useState<LoanDirection>(() =>
    defaultContactDirection(openLoans, netBase),
  )
  const direction: LoanDirection =
    directionState === 'lent' && !hasLent && hasBorrowed
      ? 'borrowed'
      : directionState === 'borrowed' && !hasBorrowed && hasLent
        ? 'lent'
        : directionState

  const availableAssets = useMemo(
    () => assetsForDirection(openLoans, direction),
    [openLoans, direction],
  )
  const [assetState, setAssetState] = useState<LoanCurrency>(
    () => assetsForDirection(openLoans, defaultContactDirection(openLoans, netBase))[0] ?? 'BDT',
  )
  const asset: LoanCurrency = availableAssets.includes(assetState)
    ? assetState
    : (availableAssets[0] ?? 'BDT')

  const bucketLoans = useMemo(
    () =>
      openLoans.filter((l) => l.direction === direction && l.remaining > 0n && l.asset === asset),
    [openLoans, direction, asset],
  )

  const totalRemaining = useMemo(
    () => bucketLoans.reduce((sum, l) => sum + l.remaining, 0n),
    [bucketLoans],
  )
  const scale =
    bucketLoans[0]?.scale ??
    (asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale)
  const totalRemainingLabel = formatMoney(totalRemaining, asset, scale)

  const matchingAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && LOAN_ASSETS.has(a.asset)),
    [accountsQuery.data],
  )
  const sameAssetAccounts = useMemo(
    () => matchingAccounts.filter((a) => a.asset === asset),
    [matchingAccounts, asset],
  )

  const form = useZodForm(repaymentFormSchema, {
    accountId:
      pickDefaultAccountId(bucketLoans, sameAssetAccounts) || (matchingAccounts[0]?.id ?? ''),
    amount: '',
    fee: '0',
    occurredAt: new Date(),
    note: '',
  })

  const selectedAccountId = form.watch('accountId')
  const selectedAccount = matchingAccounts.find((a) => a.id === selectedAccountId) ?? null
  const accountAsset = selectedAccount?.asset ?? asset
  const accountScale = selectedAccount?.scale ?? scale
  const isCrossCurrency = accountAsset !== asset
  const needsFx = isCrossCurrency || asset !== BASE_CURRENCY
  const canHaveFee = canHaveTransactionFee(selectedAccount?.type, direction === 'borrowed')

  useEffect(() => {
    if (canHaveFee) return
    if (form.getValues('fee') !== '0') {
      form.setValue('fee', '0', { shouldValidate: false })
    }
    form.clearErrors('fee')
  }, [canHaveFee, form])

  const fx = useFxRateOverride({
    asset: needsFx ? 'USD' : BASE_CURRENCY,
    liveRate: needsFx ? (ratesQuery.data?.usdBdt ?? null) : null,
    initialRate: resolveLoanFxRate(bucketLoans, null),
  })
  const parsedAmount = parseAmount(form.watch('amount') || '', accountScale)
  const convertedRemaining = isCrossCurrency
    ? convertLoanAmount(totalRemaining, asset, accountAsset, fx.effectiveRate)
    : totalRemaining
  const fullPresetLabel = formatMoney(
    convertedRemaining ?? totalRemaining,
    accountAsset,
    accountScale,
  )
  const presets = useMemo(
    () => buildRepaymentPresets(convertedRemaining ?? 0n, accountScale),
    [convertedRemaining, accountScale],
  )
  const loanCreditAmount =
    parsedAmount !== null
      ? isCrossCurrency
        ? convertLoanAmount(parsedAmount, accountAsset, asset, fx.effectiveRate)
        : parsedAmount
      : null
  const loanCreditLabel =
    isCrossCurrency && loanCreditAmount && loanCreditAmount > 0n
      ? formatMoney(loanCreditAmount, asset, scale)
      : null

  const allocationViews = useMemo<ContactAllocationView[]>(() => {
    if (!parsedAmount || parsedAmount <= 0n || bucketLoans.length === 0) return []
    const byId = new Map(bucketLoans.map((l) => [l.id, l]))
    return allocateCrossCurrencyContactRepayment(
      bucketLoans,
      parsedAmount,
      accountAsset,
      asset,
      fx.effectiveRate,
    ).map((alloc) => {
      const target = byId.get(alloc.loanId)
      return {
        loanId: alloc.loanId,
        loanLabel: target ? target.note || target.openedLabel : 'Loan',
        amountLabel: formatMoney(alloc.loanAmount, asset, scale),
        settles: alloc.settles,
      }
    })
  }, [bucketLoans, parsedAmount, accountAsset, asset, fx.effectiveRate, scale])

  const overpayAmount =
    loanCreditAmount && loanCreditAmount > totalRemaining ? loanCreditAmount - totalRemaining : 0n
  const overpayLabel = overpayAmount > 0n ? formatMoney(overpayAmount, asset, scale) : null
  const settlesAll =
    allocationViews.length > 0 &&
    allocationViews.length === bucketLoans.length &&
    allocationViews.every((a) => a.settles)

  function switchBucket(nextDirection: LoanDirection, nextAsset: LoanCurrency) {
    const nextLoans = openLoans.filter(
      (l) => l.direction === nextDirection && l.remaining > 0n && l.asset === nextAsset,
    )
    const nextSameAssetAccounts = matchingAccounts.filter((a) => a.asset === nextAsset)
    setDirectionState(nextDirection)
    setAssetState(nextAsset)
    setServerError(null)
    form.setValue('amount', '', { shouldValidate: false })
    form.setValue('fee', '0', { shouldValidate: false })
    form.setValue(
      'accountId',
      pickDefaultAccountId(nextLoans, nextSameAssetAccounts) || (matchingAccounts[0]?.id ?? ''),
      { shouldValidate: false },
    )
    form.clearErrors()
  }

  function setDirection(next: LoanDirection) {
    const nextAssets = assetsForDirection(openLoans, next)
    const nextAsset = nextAssets.includes(asset) ? asset : (nextAssets[0] ?? 'BDT')
    switchBucket(next, nextAsset)
  }

  function setAsset(next: LoanCurrency) {
    switchBucket(direction, next)
  }

  const mutation = useMutation({
    mutationFn: async ({
      values,
      closeLoan,
    }: {
      values: RepaymentFormValues
      closeLoan: boolean
    }) => {
      const amount = parseAmount(values.amount, accountScale)
      if (amount === null || amount <= 0n) throw new UserError('Enter a valid amount.')
      const fee = canHaveFee ? parseOptionalFee(values.fee, accountScale) : 0n
      if (fee === null) throw new UserError(`Use at most ${accountScale} decimal places for fee.`)

      const rateToBase = needsFx ? (fx.rateForSubmit ?? ratesQuery.data?.usdBdt ?? null) : null
      const effectiveFx = fx.effectiveRate ?? ratesQuery.data?.usdBdt ?? null
      const plan = allocateCrossCurrencyContactRepayment(
        bucketLoans,
        amount,
        accountAsset,
        asset,
        effectiveFx,
      )
      if (plan.length === 0) throw new UserError('No open loans to apply this payment to.')

      const acct = matchingAccounts.find((a) => a.id === values.accountId)
      if (direction === 'borrowed' && acct && acct.balance < amount + fee) {
        throw new UserError('Insufficient balance.')
      }

      const occurredAt = values.occurredAt.toISOString()
      const updatedAt = new Date().toISOString()
      const savedIds: string[] = []

      try {
        for (let i = 0; i < plan.length; i += 1) {
          const leg = plan[i]!
          const isLastLeg = i === plan.length - 1
          const repId = uuidv7(randomBytes(10))
          await ledger.saveRepayment({
            id: repId,
            loanId: leg.loanId,
            accountId: values.accountId,
            amount: leg.accountAmount,
            loanAmount: isCrossCurrency ? leg.loanAmount : null,
            fee: i === 0 ? fee : 0n,
            feeId: i === 0 ? uuidv7(randomBytes(10)) : undefined,
            occurredAt,
            note: values.note,
            rateToBase,
            source: 'manual',
            updatedAt,
            closeLoan: isLastLeg && closeLoan,
            writeOffId: isLastLeg && closeLoan ? uuidv7(randomBytes(10)) : undefined,
          })
          savedIds.push(repId)
        }
      } catch (err) {
        if (savedIds.length > 0) {
          const rollbackAt = new Date(Date.now() + 1000).toISOString()
          for (const savedId of savedIds) {
            try {
              await ledger.deleteRepayment(savedId, rollbackAt)
            } catch {
              // Best-effort rollback for earlier legs.
            }
          }
          await invalidate()
        }
        throw err
      }

      const lastLeg = plan[plan.length - 1]!
      const lastLoan = bucketLoans.find((l) => l.id === lastLeg.loanId)
      const evalRes = lastLoan
        ? evaluateCloseLoanPrompt(lastLoan.remaining, lastLeg.loanAmount, direction)
        : null

      return {
        count: plan.length,
        allSettled: closeLoan || plan.every((p) => p.settles),
        closeLoan,
        forgivenAlert:
          !closeLoan && evalRes?.shouldAlertForgiven && lastLoan
            ? {
                loanId: lastLoan.id,
                accountId: values.accountId,
                shortfallLabel: formatMoney(evalRes.shortfall, asset, scale),
                occurredAt,
                note: values.note.trim() || null,
                rateToBase,
              }
            : null,
      }
    },
    onSuccess: async (result) => {
      haptics.success()
      setServerError(null)
      await invalidate()
      if (result.forgivenAlert) {
        const alert = result.forgivenAlert
        toast.show({
          message: `${alert.shortfallLabel} left on this loan`,
          actionLabel: 'Mark as Loan Income',
          onAction: () =>
            void writeOff({
              loanId: alert.loanId,
              accountId: alert.accountId,
              direction: 'borrowed',
              shortfallLabel: alert.shortfallLabel,
              occurredAt: alert.occurredAt,
              note: alert.note,
              rateToBase: alert.rateToBase,
            }),
        })
      } else if (result.count > 1) {
        toast.show({
          message: result.allSettled
            ? `Settled ${result.count} loans`
            : `Payment applied to ${result.count} loans`,
        })
      }
      onSaved()
    },
    onError: (err) => setServerError(errorMessage(err)),
  })

  const submit = form.handleSubmit((values) => {
    if (!fx.validateDraft()) return
    if (isCrossCurrency && !fx.effectiveRate) {
      setServerError('Enter a valid USD/BDT exchange rate.')
      return
    }
    const amount = parseAmount(values.amount, accountScale)
    if (amount !== null && amount > 0n) {
      const plan = allocateCrossCurrencyContactRepayment(
        bucketLoans,
        amount,
        accountAsset,
        asset,
        fx.effectiveRate,
      )
      const lastLeg = plan[plan.length - 1]
      const lastLoan = lastLeg ? bucketLoans.find((l) => l.id === lastLeg.loanId) : undefined
      if (lastLeg && lastLoan) {
        const evalRes = evaluateCloseLoanPrompt(lastLoan.remaining, lastLeg.loanAmount, direction)
        if (evalRes.shouldPromptClose) {
          setPendingClose({
            values,
            shortfallLabel: formatMoney(evalRes.shortfall, asset, scale),
          })
          return
        }
      }
    }
    mutation.mutate({ values, closeLoan: false })
  })

  const occurredAt = form.watch('occurredAt')

  return {
    form,
    direction,
    hasLent,
    hasBorrowed,
    setDirection,
    asset,
    accountAsset,
    accountScale,
    isCrossCurrency,
    loanCreditLabel,
    fullPresetLabel,
    availableAssets,
    setAsset,
    bucketLoans,
    totalRemaining,
    totalRemainingLabel,
    accounts: matchingAccounts,
    canHaveFee,
    presets,
    parsedAmount,
    allocationViews,
    overpayLabel,
    settlesAll,
    fx,
    dateDisplay: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    isSubmitting: mutation.isPending,
    error: serverError,
    pendingClose,
    confirmCloseLoan: () => {
      if (!pendingClose) return
      const next = pendingClose.values
      setPendingClose(null)
      mutation.mutate({ values: next, closeLoan: true })
    },
    confirmKeepOpen: () => {
      if (!pendingClose) return
      const next = pendingClose.values
      setPendingClose(null)
      mutation.mutate({ values: next, closeLoan: false })
    },
    submit: () => void submit(),
    resetFor: () => {
      const nextDirection = defaultContactDirection(openLoans, netBase)
      const nextAsset = assetsForDirection(openLoans, nextDirection)[0] ?? 'BDT'
      const nextLoans = openLoans.filter(
        (l) => l.direction === nextDirection && l.remaining > 0n && l.asset === nextAsset,
      )
      const nextSameAssetAccounts = matchingAccounts.filter((a) => a.asset === nextAsset)
      setDirectionState(nextDirection)
      setAssetState(nextAsset)
      setServerError(null)
      setPendingClose(null)
      form.reset({
        accountId:
          pickDefaultAccountId(nextLoans, nextSameAssetAccounts) || (matchingAccounts[0]?.id ?? ''),
        amount: '',
        fee: '0',
        occurredAt: new Date(),
        note: '',
      })
    },
  }
}
