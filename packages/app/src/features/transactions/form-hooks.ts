import {
  allocateCrossCurrencyContactRepayment,
  applyAmountKey,
  BASE_CURRENCY,
  baseRate,
  canHaveTransactionFee,
  computeNextDueDate,
  convertLoanAmount,
  dayKey,
  ENTRY_KIND_LABELS,
  ENTRY_KINDS,
  evaluateCloseLoanPrompt,
  formatDayHeading,
  formatMoney,
  formatTime,
  formatTypedAmount,
  isEntryKind,
  noteKeywords,
  parseAmount,
  parseOptionalFee,
  predictAccountFromNote,
  proRataReceiptSplit,
  toTypedAmount,
  transactionFormSchema,
  uuidv7,
  weekdayOfDay,
  type AmountKey,
  type EntryKind,
  type RecurringFreq,
  type RecurringMode,
  type TransactionFormInput,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useFxRateOverride } from '../../components/fx-rate-pill'
import type { LedgerTransaction, SmsImport, TransactionDraft } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useLedger, useServices } from '../../provider/services'
import {
  defaultNonPortfolioAccountId,
  resolveAccountSelection,
  useAccounts,
  useRates,
  type Account,
} from '../accounts/hooks'
import { errorMessage, UserError } from '../auth/errors'
import { useSession } from '../auth/session'
import {
  useAutoCategory,
  useCategories,
  useExpandedCategories,
  type AutoCategoryStatus,
} from '../categories/hooks'
import { groupOpenLoansByContact, useLoans, useWriteOffLoanRemaining } from '../loans/hooks'
import {
  buildDisbursementDrafts,
  resolveDisbursementContacts,
  type DisbursementEditorItem,
} from '../receivables/components'
import { useReceivables } from '../receivables/hooks'
import { useRecurringRules } from '../recurring'
import {
  createInitialSplitState,
  resolveSplitShares,
  type SplitBillState,
} from '../splits/components'
import { useTagInput } from '../tags/hooks'
import { useToast } from '../toast/toast'
import {
  quickCategories,
  useDeleteTransaction,
  useInvalidateLedger,
  useNoteAccountHistory,
  useQuickAddDefaults,
} from './hooks'

/** Categories shown before "All categories" is opened. */
const QUICK_CATEGORY_COUNT = 8

export const KIND_OPTIONS = ENTRY_KINDS.map((kind) => ({
  value: kind,
  label: ENTRY_KIND_LABELS[kind],
}))

export type EntrySubType =
  'regular' | 'lend' | 'repay_loan' | 'disburse' | 'loan_repaid' | 'receivable_receipt' | 'borrow'

export const EXPENSE_SUBTYPE_OPTIONS: { value: EntrySubType; label: string }[] = [
  { value: 'regular', label: 'Expense' },
  { value: 'lend', label: 'Lend' },
  { value: 'repay_loan', label: 'Repay loan' },
  { value: 'disburse', label: 'Disburse' },
]

export const INCOME_SUBTYPE_OPTIONS: { value: EntrySubType; label: string }[] = [
  { value: 'regular', label: 'Income' },
  { value: 'loan_repaid', label: 'Loan repayment' },
  { value: 'receivable_receipt', label: 'Receivable' },
  { value: 'borrow', label: 'Borrow' },
]

type SpecialSubmitInput = {
  subType: Exclude<EntrySubType, 'regular'>
  accountId: string
  asset: string
  amount: bigint
  fee: bigint
  occurredAt: string
  note: string
  rateToBase: string | null
  loanRateToBase?: string | null
  closeLoan?: boolean
}

function initialValues(
  existing: LedgerTransaction | null,
  scale: number,
  existingFee: LedgerTransaction | null = null,
): TransactionFormInput {
  if (!existing || !isEntryKind(existing.kind)) {
    return {
      kind: 'expense',
      amount: '',
      fee: '0',
      accountId: '',
      asset: '',
      categoryId: '',
      occurredAt: new Date(),
      note: '',
      tags: [],
    }
  }
  const feeMinor = existingFee
    ? existingFee.amount < 0n
      ? -existingFee.amount
      : existingFee.amount
    : 0n
  return {
    kind: existing.kind,
    amount: toTypedAmount(existing.amount, scale),
    fee: feeMinor > 0n ? toTypedAmount(feeMinor, scale) : '0',
    accountId: existing.accountId,
    asset: existing.asset,
    categoryId: existing.categoryId ?? '',
    occurredAt: new Date(existing.occurredAt),
    note: existing.note ?? '',
    tags: existing.tags.map((t) => t.name),
  }
}

/**
 * `auto` lets the note pick the category (F15, on-device); picking one switches to `manual`.
 * New entries start in auto; edits start in manual so the saved category is kept.
 */
export type CategoryMode = 'auto' | 'manual'

/**
 * Quick add (F8) and edit (F9) share this form. For edits, render it only once the
 * transaction and accounts have loaded (see TransactionRoute).
 */
export function useTransactionEditor(
  existing: LedgerTransaction | null,
  options?: {
    categoryId?: string
    existingFee?: LedgerTransaction | null
    smsImport?: SmsImport | null
  },
) {
  const router = useAppRouter()
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const invalidate = useInvalidateLedger()
  const accounts = useAccounts()
  const rates = useRates()
  const categories = useCategories()
  const defaults = useQuickAddDefaults()
  const noteAccountHistory = useNoteAccountHistory()
  const deletion = useDeleteTransaction()
  const [accountManuallyPicked, setAccountManuallyPicked] = useState(Boolean(existing))
  const [showAllCategories, setShowAllCategories] = useState(false)
  const [staleEdit, setStaleEdit] = useState(false)
  const [categoryMode, setCategoryMode] = useState<CategoryMode>(existing ? 'manual' : 'auto')
  const [repeatEnabled, setRepeatEnabled] = useState(false)
  const [repeatFreq, setRepeatFreq] = useState<Exclude<RecurringFreq, 'custom'>>('monthly')
  const [repeatMode, setRepeatMode] = useState<RecurringMode>('confirm')
  const [linkedRecurringRuleId, setLinkedRecurringRuleId] = useState('')
  const recurringQuery = useRecurringRules()

  // Split bill state (F55, new expense only)
  const [splitState, setSplitState] = useState<SplitBillState>(() =>
    createInitialSplitState(new Date()),
  )
  // Direct income disbursement state (F54, new income only)
  const [disburseEnabled, setDisburseEnabled] = useState(false)
  const [disburseMode, setDisburseMode] = useState<'lump' | 'itemized'>('lump')
  const [disburseLumpAmount, setDisburseLumpAmount] = useState('')
  const [disburseLumpName, setDisburseLumpName] = useState('')
  const [disburseItems, setDisburseItems] = useState<DisbursementEditorItem[]>([])
  const [disbursePayNow, setDisbursePayNow] = useState(false)
  const [disbursePayAccountId, setDisbursePayAccountId] = useState('')
  const [specialError, setSpecialError] = useState<string | null>(null)

  // Expanded outflow/inflow sub-type state (new entries only)
  const [subType, setSubType] = useState<EntrySubType>('regular')
  const [selectedContactId, setSelectedContactId] = useState('')
  const [loanDueAt, setLoanDueAt] = useState<Date | null>(null)
  const [selectedRepayGroupKey, setSelectedRepayGroupKey] = useState('')
  const [selectedReceivableId, setSelectedReceivableId] = useState('')
  const [selectedDisbursementItemId, setSelectedDisbursementItemId] = useState('')
  const [pendingClose, setPendingClose] = useState<{
    input: SpecialSubmitInput
    shortfallLabel: string
  } | null>(null)

  const toast = useToast()
  const { writeOff } = useWriteOffLoanRemaining()
  const loansQuery = useLoans()
  const receivablesQuery = useReceivables()

  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId) && !existing,
    queryFn: () => ledger.listContacts(),
  })

  const existingAccount = accounts.data?.find((a) => a.id === existing?.accountId)
  const existingScale =
    (existing
      ? existingAccount?.holdings.find((h) => h.asset === existing.asset)?.scale
      : undefined) ??
    existingAccount?.scale ??
    2
  const form = useZodForm(
    transactionFormSchema,
    initialValues(existing, existingScale, options?.existingFee ?? null),
  )
  const {
    kind,
    amount,
    accountId,
    asset: pickedAsset,
    categoryId,
    occurredAt,
    note,
    tags,
  } = form.watch()
  const isRegular = subType === 'regular' || Boolean(existing)
  const auto = useAutoCategory(note, kind, isRegular && categoryMode === 'auto')

  // In auto mode the form's category follows AI detection (and the type).
  useEffect(() => {
    if (!isRegular || categoryMode !== 'auto') return
    const next = auto.categoryId ?? ''
    if (form.getValues('categoryId') !== next) {
      form.setValue('categoryId', next, { shouldValidate: form.formState.isSubmitted })
    }
  }, [isRegular, categoryMode, auto.categoryId, form])

  // Active liquid accounts, plus an edited row's account so it still shows as picked.
  const accountOptions = useMemo(
    () =>
      (accounts.data ?? []).filter(
        (a) => (!a.archived && a.isLiquid) || a.id === existing?.accountId,
      ),
    [accounts.data, existing?.accountId],
  )
  const account: Account | undefined = accountOptions.find((a) => a.id === accountId)
  const accountSel = resolveAccountSelection(account, pickedAsset)
  const asset = accountSel.asset
  const accountScale = accountSel.scale
  const isOutgoingEntry = isRegular
    ? kind === 'expense' && !linkedRecurringRuleId
    : subType === 'lend' || subType === 'repay_loan' || subType === 'disburse'
  const canHaveFee = canHaveTransactionFee(account?.type, isOutgoingEntry)

  const matchingRecurring = useMemo(() => {
    if (existing || !isRegular) return []
    return (recurringQuery.data?.active ?? []).filter((r) => r.kind === kind)
  }, [existing, isRegular, kind, recurringQuery.data?.active])

  useEffect(() => {
    if (!linkedRecurringRuleId || !recurringQuery.data) return
    if (!matchingRecurring.some((r) => r.id === linkedRecurringRuleId)) {
      setLinkedRecurringRuleId('')
    }
  }, [linkedRecurringRuleId, matchingRecurring, recurringQuery.data])

  const liveContacts = useMemo(
    () => (contactsQuery.data ?? []).filter((c) => !c.deleted),
    [contactsQuery.data],
  )
  const matchingBorrowedLoans = useMemo(
    () =>
      (loansQuery.data?.items ?? []).filter(
        (l) => l.status !== 'settled' && l.direction === 'borrowed',
      ),
    [loansQuery.data?.items],
  )
  const matchingLentLoans = useMemo(
    () =>
      (loansQuery.data?.items ?? []).filter(
        (l) => l.status !== 'settled' && l.direction === 'lent',
      ),
    [loansQuery.data?.items],
  )
  const matchingLoans = subType === 'repay_loan' ? matchingBorrowedLoans : matchingLentLoans
  const matchingLoanContacts = useMemo(
    () => groupOpenLoansByContact(matchingLoans),
    [matchingLoans],
  )
  const selectedRepayContact =
    matchingLoanContacts.find((g) => g.key === selectedRepayGroupKey) ?? null
  const isCrossCurrencyLoan = Boolean(
    (subType === 'repay_loan' || subType === 'loan_repaid') &&
    selectedRepayContact &&
    selectedRepayContact.asset !== asset,
  )

  const matchingDisburseReceivables = useMemo(
    () =>
      (receivablesQuery.data?.items ?? []).filter(
        (r) => r.remainingToDisburse > 0n && r.asset === asset,
      ),
    [receivablesQuery.data?.items, asset],
  )
  const matchingReceiptReceivables = useMemo(
    () =>
      (receivablesQuery.data?.items ?? []).filter(
        (r) => r.remainingToReceive > 0n && r.asset === asset,
      ),
    [receivablesQuery.data?.items, asset],
  )
  const matchingReceivables =
    subType === 'disburse' ? matchingDisburseReceivables : matchingReceiptReceivables
  const selectedReceivable = matchingReceivables.find((r) => r.id === selectedReceivableId) ?? null
  const matchingDisburseItems = useMemo(
    () =>
      subType === 'disburse' && selectedReceivable
        ? selectedReceivable.itemViews.filter((it) => it.remainingAmount > 0n)
        : [],
    [subType, selectedReceivable],
  )
  const selectedDisburseItem =
    matchingDisburseItems.find((it) => it.id === selectedDisbursementItemId) ?? null

  // Switching to Cash or Income hides the fee field and resets it to 0.
  useEffect(() => {
    if (canHaveFee) return
    if (form.getValues('fee') !== '0') {
      form.setValue('fee', '0', { shouldValidate: false })
    }
    form.clearErrors('fee')
  }, [canHaveFee, form])

  const liveRate = rates.data ? baseRate(asset, rates.data) : null
  const fx = useFxRateOverride({
    asset,
    liveRate,
    initialRate: existing && existing.asset === asset ? existing.rateToBase : null,
  })
  const loanFx = useFxRateOverride({
    asset: isCrossCurrencyLoan && asset === BASE_CURRENCY ? 'USD' : BASE_CURRENCY,
    liveRate: rates.data?.usdBdt ?? null,
    initialRate: selectedRepayContact?.rateToBase ?? null,
  })
  const activeLoanFx = isCrossCurrencyLoan ? (asset === BASE_CURRENCY ? loanFx : fx) : null
  const parsedAmountMinor = parseAmount(amount, accountScale)
  const displayLoanContacts = useMemo(
    () =>
      matchingLoanContacts.map((group) => {
        const isDifferent = group.asset !== asset
        const converted = isDifferent
          ? convertLoanAmount(
              group.totalRemaining,
              group.asset,
              asset,
              group.rateToBase ?? rates.data?.usdBdt,
            )
          : group.totalRemaining
        return {
          ...group,
          displayAmountLabel:
            converted !== null
              ? formatMoney(converted, asset, accountScale)
              : group.totalRemainingLabel,
          displaySubtitle: isDifferent
            ? `${group.totalRemainingLabel} · ${group.subtitle}`
            : group.subtitle,
        }
      }),
    [matchingLoanContacts, asset, accountScale, rates.data?.usdBdt],
  )
  const crossCurrencyLoanCredit =
    isCrossCurrencyLoan && selectedRepayContact && parsedAmountMinor && parsedAmountMinor > 0n
      ? convertLoanAmount(
          parsedAmountMinor,
          asset,
          selectedRepayContact.asset,
          activeLoanFx?.effectiveRate,
        )
      : null
  const crossCurrencyLoanCreditLabel =
    isCrossCurrencyLoan && selectedRepayContact && crossCurrencyLoanCredit !== null
      ? formatMoney(crossCurrencyLoanCredit, selectedRepayContact.asset, selectedRepayContact.scale)
      : null
  const selectedRepayRemainingInAccountAsset =
    selectedRepayContact && selectedRepayContact.asset !== asset
      ? (convertLoanAmount(
          selectedRepayContact.totalRemaining,
          selectedRepayContact.asset,
          asset,
          activeLoanFx?.effectiveRate,
        ) ?? 0n)
      : (selectedRepayContact?.totalRemaining ?? 0n)

  const eligibleAccountIds = useMemo(
    () => new Set(accountOptions.map((a) => a.id)),
    [accountOptions],
  )
  const predictedAccount = useMemo(() => {
    if (
      existing ||
      accountManuallyPicked ||
      !noteAccountHistory.data ||
      eligibleAccountIds.size === 0
    ) {
      return null
    }
    const match = predictAccountFromNote({
      note,
      kind,
      history: noteAccountHistory.data,
      eligibleAccountIds,
    })
    if (!match) return null
    const acc = accountOptions.find((a) => a.id === match.accountId)
    if (!acc) return null
    const resolvedAsset = acc.holdings.some((h) => h.asset === match.asset)
      ? match.asset
      : acc.asset
    return { accountId: acc.id, asset: resolvedAsset }
  }, [
    existing,
    accountManuallyPicked,
    noteAccountHistory.data,
    eligibleAccountIds,
    note,
    kind,
    accountOptions,
  ])

  // New entries predict the account from similar past titles, falling back to last used account.
  useEffect(() => {
    if (existing || accountManuallyPicked || accountOptions.length === 0) return
    if (predictedAccount) {
      if (
        form.getValues('accountId') !== predictedAccount.accountId ||
        form.getValues('asset') !== predictedAccount.asset
      ) {
        form.setValue('accountId', predictedAccount.accountId)
        form.setValue('asset', predictedAccount.asset)
      }
      return
    }
    if (defaults.isPending) return
    const fallbackId = defaultNonPortfolioAccountId(accountOptions, defaults.data?.accountId)
    if (!fallbackId) return
    const fallbackAcc = accountOptions.find((a) => a.id === fallbackId)
    if (!fallbackAcc) return
    if (
      form.getValues('accountId') !== fallbackAcc.id ||
      form.getValues('asset') !== fallbackAcc.asset
    ) {
      form.setValue('accountId', fallbackAcc.id)
      form.setValue('asset', fallbackAcc.asset)
    }
  }, [
    existing,
    accountManuallyPicked,
    accountOptions,
    predictedAccount,
    defaults.isPending,
    defaults.data?.accountId,
    form,
  ])

  const categoryOptions = useMemo(
    () => ({
      quick: quickCategories(categories.data, defaults.data, kind, QUICK_CATEGORY_COUNT),
      groups: categories.data?.groups[kind] ?? [],
    }),
    [categories.data, defaults.data, kind],
  )

  // A category passed in (Home's quick log) is picked once categories load; it sets the type.
  const presetApplied = useRef(false)
  useEffect(() => {
    if (existing || presetApplied.current || !options?.categoryId || !categories.data) return
    presetApplied.current = true
    const preset = categories.data.byId.get(options.categoryId)
    if (!preset || preset.archived) return
    setCategoryMode('manual')
    form.setValue('kind', preset.kind)
    form.setValue('categoryId', preset.id)
  }, [existing, options?.categoryId, categories.data, form])

  // Prefill from a pending SMS / app-notification / connector import (re-runs if re-analyzed).
  const smsPrefillAppliedRef = useRef<string | null>(null)
  useEffect(() => {
    const sms = options?.smsImport
    if (existing || !sms || !accounts.data) return
    if (sms.kind === 'loan_repayment' && !loansQuery.data) return
    const key = `${sms.id}:${sms.updatedAt}`
    if (smsPrefillAppliedRef.current === key) return
    smsPrefillAppliedRef.current = key

    let nextKind: EntryKind = 'expense'
    let nextSubType: EntrySubType = 'regular'
    if (sms.kind === 'income') {
      nextKind = 'income'
    } else if (sms.kind === 'loan') {
      if (sms.loanDirection === 'borrowed') {
        nextKind = 'income'
        nextSubType = 'borrow'
      } else {
        nextKind = 'expense'
        nextSubType = 'lend'
      }
      setSelectedContactId(sms.contactId ?? '')
    } else if (sms.kind === 'loan_repayment') {
      const targetLoan = sms.loanId ? loansQuery.data?.byId.get(sms.loanId) : undefined
      if (targetLoan?.direction === 'borrowed') {
        nextKind = 'expense'
        nextSubType = 'repay_loan'
      } else {
        nextKind = 'income'
        nextSubType = 'loan_repaid'
      }
      setSelectedRepayGroupKey(
        targetLoan ? `${targetLoan.contactId}:${targetLoan.direction}:${targetLoan.asset}` : '',
      )
    } else if (sms.kind === 'disbursement') {
      nextKind = 'expense'
      nextSubType = 'disburse'
      setSelectedReceivableId(sms.receivableId ?? '')
      setSelectedDisbursementItemId(sms.disbursementItemId ?? '')
    } else if (sms.kind === 'receivable_receipt') {
      nextKind = 'income'
      nextSubType = 'receivable_receipt'
      setSelectedReceivableId(sms.receivableId ?? '')
    }

    form.setValue('kind', nextKind)
    setSubType(nextSubType)

    const acct = sms.accountId ? accounts.data.find((a) => a.id === sms.accountId) : undefined
    const resolvedAsset = sms.asset ?? acct?.asset ?? 'BDT'
    const scale =
      acct?.holdings.find((h) => h.asset === resolvedAsset)?.scale ??
      acct?.scale ??
      (resolvedAsset === 'USD' ? 2 : 2)

    if (acct) {
      setAccountManuallyPicked(true)
      form.setValue('accountId', acct.id)
      form.setValue('asset', resolvedAsset)
    }
    if (sms.amount !== null) {
      form.setValue('amount', toTypedAmount(sms.amount, scale))
    }
    form.setValue('fee', sms.fee > 0n ? toTypedAmount(sms.fee, scale) : '0')
    form.setValue('note', sms.title ?? sms.senderAddress)
    form.setValue('occurredAt', new Date(sms.receivedAt))
    if (nextSubType === 'regular') {
      setLinkedRecurringRuleId(sms.recurringRuleId ?? '')
      if (sms.categoryId) {
        setCategoryMode('manual')
        form.setValue('categoryId', sms.categoryId)
      }
    } else {
      setLinkedRecurringRuleId('')
    }
  }, [existing, options?.smsImport, accounts.data, loansQuery.data, form])

  const category = categories.data?.byId.get(categoryId)
  // Subcategories stay collapsed (F14) except under the picked category's parent.
  const categoryExpanded = useExpandedCategories(category?.parentId)
  const tagInput = useTagInput(tags, (next) => form.setValue('tags', next, { shouldDirty: true }))

  const save = useMutation({
    // Learning is best effort: a failed lookup table write never fails the save.
    mutationFn: async ({
      draft,
      learn,
      resolveAuto,
    }: {
      draft: TransactionDraft
      learn: boolean
      resolveAuto: boolean
    }) => {
      let resolvedCategoryId = draft.categoryId
      if (resolveAuto) {
        const picked = await auto.resolveNow(draft.note, draft.kind)
        if (picked) resolvedCategoryId = picked
      }

      const createRecurringRuleIfEnabled = async (applied: boolean, resolvedCategoryId: string) => {
        if (!applied || existing || !repeatEnabled) return
        const startDay = dayKey(draft.occurredAt)
        const unit =
          repeatFreq === 'daily'
            ? 'day'
            : repeatFreq === 'weekly'
              ? 'week'
              : repeatFreq === 'monthly'
                ? 'month'
                : 'year'
        const byWeekday = unit === 'week' ? [weekdayOfDay(startDay)] : null
        const byMonthday = unit === 'month' ? Number(startDay.slice(8, 10)) || 1 : null
        const nextDueDate = computeNextDueDate(startDay, {
          freq: repeatFreq,
          intervalUnit: unit,
          intervalCount: 1,
          byWeekday,
          byMonthday,
        })
        await ledger
          .saveRecurringRule({
            id: uuidv7(randomBytes(10)),
            kind: draft.kind,
            accountId: draft.accountId,
            asset: draft.asset,
            amount: draft.amount,
            categoryId: resolvedCategoryId,
            note: draft.note.trim(),
            tags: draft.tags,
            freq: repeatFreq,
            intervalUnit: unit,
            intervalCount: 1,
            byWeekday,
            byMonthday,
            nextDueDate,
            mode: repeatMode,
            remindDaysBefore: 1,
            endsAt: null,
            remainingOccurrences: null,
            updatedAt: draft.updatedAt,
          })
          .catch(() => {})
      }

      if (!existing && draft.kind === 'expense' && splitState.enabled) {
        const scale = account?.scale ?? 2
        const resolved = resolveSplitShares(splitState, draft.amount, scale)
        if (!resolved.valid) {
          throw new UserError('Pick at least one person and make sure shares add up to the total')
        }
        const splitId = uuidv7(randomBytes(10))
        const groupId = uuidv7(randomBytes(10))
        const applied = await ledger.saveSplitExpense({
          id: splitId,
          groupId,
          expenseTxId: draft.id,
          feeTxId: draft.feeId ?? uuidv7(randomBytes(10)),
          accountId: draft.accountId,
          categoryId: resolvedCategoryId,
          totalAmount: draft.amount,
          myShare: resolved.myShare,
          fee: draft.fee ?? 0n,
          occurredAt: draft.occurredAt,
          dueAt: splitState.dueAt.toISOString(),
          note: draft.note,
          tags: draft.tags,
          splitMode: splitState.mode,
          participants: resolved.participants.map((p) => ({
            contactId: p.contactId,
            amount: p.amount,
            loanId: uuidv7(randomBytes(10)),
            txId: uuidv7(randomBytes(10)),
          })),
          rateToBase: draft.rateToBase,
          updatedAt: draft.updatedAt,
        })
        await createRecurringRuleIfEnabled(applied, resolvedCategoryId)
        if (applied && options?.smsImport) {
          await ledger.markSmsImportConfirmed(options.smsImport.id, draft.id, draft.updatedAt)
        }
        if (applied && learn) {
          await ledger
            .learnCategoryRules(noteKeywords(draft.note), resolvedCategoryId, draft.updatedAt)
            .catch(() => {})
        }
        return { applied, learned: applied && learn, extraInvalidate: 'splits' as const }
      }

      if (!existing && draft.kind === 'income' && disburseEnabled) {
        const scale = account?.scale ?? 2
        const items = buildDisbursementDrafts(
          disburseMode,
          disburseLumpAmount,
          disburseLumpName,
          disburseItems,
          scale,
          randomBytes,
        )
        const disbTotal = items.reduce((sum, it) => sum + it.plannedAmount, 0n)
        if (items.length === 0 || disbTotal <= 0n || disbTotal > draft.amount) {
          throw new UserError(
            'Disbursement total must be greater than 0 and at most the income amount',
          )
        }
        const { drafts: resolvedItems, createdAny } = await resolveDisbursementContacts(
          items,
          contactsQuery.data ?? [],
          ledger,
          randomBytes,
        )
        if (createdAny) {
          await queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) })
        }
        const applied = await ledger.createDirectIncomeWithDisbursement({
          receivableId: uuidv7(randomBytes(10)),
          groupId: uuidv7(randomBytes(10)),
          incomeTxId: draft.id,
          holdTxId: uuidv7(randomBytes(10)),
          accountId: draft.accountId,
          categoryId: resolvedCategoryId,
          totalAmount: draft.amount,
          occurredAt: draft.occurredAt,
          note: draft.note,
          tags: draft.tags,
          rateToBase: draft.rateToBase,
          payNow: disbursePayNow,
          payAccountId: disbursePayNow ? disbursePayAccountId || draft.accountId : null,
          items: resolvedItems,
          updatedAt: draft.updatedAt,
        })
        if (applied && learn) {
          await ledger
            .learnCategoryRules(noteKeywords(draft.note), resolvedCategoryId, draft.updatedAt)
            .catch(() => {})
        }
        return { applied, learned: applied && learn, extraInvalidate: 'receivables' as const }
      }

      if (!existing && isRegular && linkedRecurringRuleId) {
        await ledger.confirmRecurringOccurrence({
          ruleId: linkedRecurringRuleId,
          txId: draft.id,
          amount: draft.amount,
          accountId: draft.accountId,
          asset: draft.asset,
          occurredAt: draft.occurredAt,
          note: draft.note,
          rateToBase: draft.rateToBase,
          updatedAt: draft.updatedAt,
        })
        if (options?.smsImport) {
          await ledger.markSmsImportConfirmed(options.smsImport.id, draft.id, draft.updatedAt, {
            kind: draft.kind,
            transferDirection: null,
            accountId: draft.accountId,
            peerAccountId: null,
            amount: draft.amount,
            fee: 0n,
            title: draft.note,
            categoryId: null,
            loanId: null,
            contactId: null,
            loanDirection: null,
            receivableId: null,
            disbursementItemId: null,
            recurringRuleId: linkedRecurringRuleId,
          })
        }
        return { applied: true, learned: false, extraInvalidate: 'recurring' as const }
      }

      const applied = await ledger.saveTransaction({ ...draft, categoryId: resolvedCategoryId })
      await createRecurringRuleIfEnabled(applied, resolvedCategoryId)
      if (applied && options?.smsImport) {
        await ledger.markSmsImportConfirmed(options.smsImport.id, draft.id, draft.updatedAt, {
          kind: draft.kind,
          transferDirection: null,
          accountId: draft.accountId,
          peerAccountId: null,
          amount: draft.amount,
          fee: draft.fee ?? 0n,
          title: draft.note,
          categoryId: resolvedCategoryId,
          loanId: null,
          contactId: null,
          loanDirection: null,
          receivableId: null,
          disbursementItemId: null,
          recurringRuleId: null,
        })
      }
      if (applied && learn) {
        await ledger
          .learnCategoryRules(noteKeywords(draft.note), resolvedCategoryId, draft.updatedAt)
          .catch(() => {})
      }
      return { applied, learned: applied && learn, extraInvalidate: null }
    },
    onSuccess: async ({ applied, learned, extraInvalidate }) => {
      if (!applied) {
        setStaleEdit(true)
        return
      }
      await Promise.all([
        invalidate(),
        options?.smsImport
          ? queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
          : Promise.resolve(),
        extraInvalidate === 'splits'
          ? Promise.all([
              queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
              queryClient.invalidateQueries({ queryKey: queryKeys.splitExpenses(userId) }),
            ])
          : extraInvalidate === 'receivables'
            ? queryClient.invalidateQueries({ queryKey: queryKeys.receivables(userId) })
            : extraInvalidate === 'recurring'
              ? queryClient.invalidateQueries({ queryKey: queryKeys.recurringRules(userId) })
              : Promise.resolve(),
        learned
          ? queryClient.invalidateQueries({ queryKey: queryKeys.aiCategoryAll(userId) })
          : Promise.resolve(),
      ])
      router.back(existing || options?.smsImport ? ROUTES.activity : ROUTES.home)
    },
    onError: (err) => {
      console.error('[TransactionForm] save failed:', err)
    },
  })

  const saveSpecial = useMutation({
    mutationFn: async (input: SpecialSubmitInput) => {
      const updatedAt = new Date().toISOString()
      const txSource = options?.smsImport ? 'sms' : 'manual'

      if (input.subType === 'lend' || input.subType === 'borrow') {
        const contact = liveContacts.find((c) => c.id === selectedContactId)
        if (!contact) throw new UserError('Pick a contact')
        if (input.asset !== 'BDT' && input.asset !== 'USD') {
          throw new UserError('Loans only support BDT or USD accounts')
        }
        const direction = input.subType === 'lend' ? 'lent' : 'borrowed'
        const defaultNote =
          direction === 'lent' ? `Lent to ${contact.name}` : `Borrowed from ${contact.name}`
        const finalNote = input.note || defaultNote
        const loanId = uuidv7(randomBytes(10))
        await ledger.saveLoan({
          id: loanId,
          txId: uuidv7(randomBytes(10)),
          contactId: contact.id,
          direction,
          accountId: input.accountId,
          asset: input.asset,
          principal: input.amount,
          fee: direction === 'lent' ? input.fee : 0n,
          feeId: direction === 'lent' && input.fee > 0n ? uuidv7(randomBytes(10)) : undefined,
          openedAt: input.occurredAt,
          dueAt: loanDueAt ? loanDueAt.toISOString() : null,
          note: finalNote,
          rateToBase: input.rateToBase,
          source: txSource,
          updatedAt,
        })
        if (options?.smsImport) {
          await ledger.markSmsImportConfirmed(options.smsImport.id, loanId, updatedAt, {
            kind: 'loan',
            transferDirection: null,
            accountId: input.accountId,
            peerAccountId: null,
            amount: input.amount,
            fee: direction === 'lent' ? input.fee : 0n,
            title: finalNote,
            categoryId: null,
            loanId: null,
            contactId: contact.id,
            loanDirection: direction,
            receivableId: null,
            disbursementItemId: null,
            recurringRuleId: null,
          })
        }
        return { kind: 'loan' as const }
      }

      if (input.subType === 'repay_loan' || input.subType === 'loan_repaid') {
        const group = matchingLoanContacts.find((g) => g.key === selectedRepayGroupKey)
        if (!group) throw new UserError('Pick a person with an open loan')
        const isCross = group.asset !== input.asset
        const effectiveRate = isCross
          ? (input.loanRateToBase ?? input.rateToBase)
          : input.rateToBase
        const plan = allocateCrossCurrencyContactRepayment(
          group.loans,
          input.amount,
          input.asset,
          group.asset,
          effectiveRate,
        )
        if (plan.length === 0) throw new UserError('No open loans to apply this payment to.')
        const defaultNote =
          input.subType === 'repay_loan'
            ? `Repaid ${group.contactName}`
            : `Repayment from ${group.contactName}`
        const finalNote = input.note || defaultNote
        const savedIds: string[] = []
        try {
          for (let i = 0; i < plan.length; i += 1) {
            const leg = plan[i]!
            const isLastLeg = i === plan.length - 1
            const repId = uuidv7(randomBytes(10))
            await ledger.saveRepayment({
              id: repId,
              loanId: leg.loanId,
              accountId: input.accountId,
              amount: leg.accountAmount,
              loanAmount: isCross ? leg.loanAmount : null,
              fee: i === 0 && input.subType === 'repay_loan' ? input.fee : 0n,
              feeId:
                i === 0 && input.subType === 'repay_loan' && input.fee > 0n
                  ? uuidv7(randomBytes(10))
                  : undefined,
              occurredAt: input.occurredAt,
              note: finalNote,
              rateToBase: effectiveRate ?? null,
              source: txSource,
              updatedAt,
              closeLoan: isLastLeg ? input.closeLoan : undefined,
              writeOffId: isLastLeg && input.closeLoan ? uuidv7(randomBytes(10)) : undefined,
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
        const lastLoan = group.loans.find((l) => l.id === lastLeg.loanId)
        if (!lastLoan) throw new UserError('No open loans to apply this payment to.')

        if (options?.smsImport) {
          await ledger.markSmsImportConfirmed(options.smsImport.id, savedIds[0]!, updatedAt, {
            kind: 'loan_repayment',
            transferDirection: null,
            accountId: input.accountId,
            peerAccountId: null,
            amount: input.amount,
            fee: input.subType === 'repay_loan' ? input.fee : 0n,
            title: finalNote,
            categoryId: null,
            loanId: plan[0]!.loanId,
            contactId: null,
            loanDirection: null,
            receivableId: null,
            disbursementItemId: null,
            recurringRuleId: null,
          })
        }
        return {
          kind: 'repay' as const,
          group,
          lastLeg,
          lastLoan,
          legCount: plan.length,
          allSettled: Boolean(input.closeLoan) || plan.every((p) => p.settles),
        }
      }

      if (input.subType === 'disburse') {
        const rec = matchingDisburseReceivables.find((r) => r.id === selectedReceivableId)
        if (!rec) throw new UserError(`Pick a ${input.asset} receivable to disburse`)
        const item = selectedDisbursementItemId
          ? rec.itemViews.find((it) => it.id === selectedDisbursementItemId)
          : undefined
        const defaultNote = item
          ? `Disbursed to ${item.recipientName} · ${rec.title}`
          : `Disbursed · ${rec.title}`
        const finalNote = input.note || defaultNote
        const txId = uuidv7(randomBytes(10))
        await ledger.recordDisbursement({
          id: txId,
          receivableId: rec.id,
          disbursementItemId: selectedDisbursementItemId || null,
          accountId: input.accountId,
          amount: input.amount,
          fee: input.fee,
          feeId: uuidv7(randomBytes(10)),
          occurredAt: input.occurredAt,
          note: finalNote,
          rateToBase: input.rateToBase,
          updatedAt,
        })
        if (options?.smsImport) {
          await ledger.markSmsImportConfirmed(options.smsImport.id, txId, updatedAt, {
            kind: 'disbursement',
            transferDirection: null,
            accountId: input.accountId,
            peerAccountId: null,
            amount: input.amount,
            fee: input.fee,
            title: finalNote,
            categoryId: null,
            loanId: null,
            contactId: null,
            loanDirection: null,
            receivableId: rec.id,
            disbursementItemId: selectedDisbursementItemId || null,
            recurringRuleId: null,
          })
        }
        return { kind: 'receivable' as const }
      }

      const rec = matchingReceiptReceivables.find((r) => r.id === selectedReceivableId)
      if (!rec) throw new UserError(`Pick a pending ${input.asset} receivable`)
      const { incomePart, holdPart } = proRataReceiptSplit({
        receiptAmount: input.amount,
        expectedAmount: rec.expectedAmount,
        plannedDisbursement: rec.plannedDisbursement,
        alreadyReceived: rec.receivedGross,
        alreadyHeld: rec.heldTotal,
      })
      const finalNote = input.note || `Received · ${rec.title}`
      const groupId = uuidv7(randomBytes(10))
      await ledger.recordReceivableReceipt({
        receivableId: rec.id,
        groupId,
        incomeTxId: uuidv7(randomBytes(10)),
        holdTxId: uuidv7(randomBytes(10)),
        accountId: input.accountId,
        incomeAmount: incomePart,
        holdAmount: holdPart,
        occurredAt: input.occurredAt,
        note: finalNote,
        rateToBase: input.rateToBase,
        updatedAt,
      })
      if (options?.smsImport) {
        await ledger.markSmsImportConfirmed(options.smsImport.id, groupId, updatedAt, {
          kind: 'receivable_receipt',
          transferDirection: null,
          accountId: input.accountId,
          peerAccountId: null,
          amount: input.amount,
          fee: 0n,
          title: finalNote,
          categoryId: null,
          loanId: null,
          contactId: null,
          loanDirection: null,
          receivableId: rec.id,
          disbursementItemId: null,
          recurringRuleId: null,
        })
      }
      return { kind: 'receivable' as const }
    },
    onSuccess: async (res, input) => {
      await Promise.all([
        invalidate(),
        options?.smsImport
          ? queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
          : Promise.resolve(),
        res.kind === 'loan' || res.kind === 'repay'
          ? Promise.all([
              queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
              queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) }),
              queryClient.invalidateQueries({ queryKey: queryKeys.splitExpenses(userId) }),
            ])
          : queryClient.invalidateQueries({ queryKey: queryKeys.receivables(userId) }),
      ])
      if (res.kind === 'repay') {
        const evalRes = evaluateCloseLoanPrompt(
          res.lastLoan.remaining,
          res.lastLeg.loanAmount,
          res.lastLoan.direction,
        )
        if (!input.closeLoan && evalRes.shouldAlertForgiven) {
          const shortfallLabel = formatMoney(
            evalRes.shortfall,
            res.lastLoan.asset,
            res.lastLoan.scale,
          )
          toast.show({
            message: `${shortfallLabel} left on ${res.lastLoan.contactName}'s loan`,
            actionLabel: 'Mark as Loan Income',
            onAction: () =>
              void writeOff({
                loanId: res.lastLoan.id,
                accountId: input.accountId,
                direction: res.lastLoan.direction,
                shortfallLabel,
                occurredAt: input.occurredAt,
                note: input.note || null,
                rateToBase: input.loanRateToBase ?? input.rateToBase,
                source: options?.smsImport ? 'sms' : 'manual',
              }),
          })
        } else if (res.legCount > 1) {
          toast.show({
            message: res.allSettled
              ? `Settled ${res.legCount} loans`
              : `Payment applied to ${res.legCount} loans`,
          })
        }
      }
      router.back(options?.smsImport ? ROUTES.activity : ROUTES.home)
    },
    onError: (err) => {
      console.error('[TransactionForm] special save failed:', err)
    },
  })

  const submit = () => {
    if (subType === 'regular' || existing) {
      void form.handleSubmit((values) => {
        if (!account || !accountSel.isValid) {
          form.setError('accountId', { message: 'Pick a holding' })
          return
        }
        const scale = accountScale
        const minor = parseAmount(values.amount, scale)
        if (minor === null) {
          form.setError('amount', { message: `Use at most ${scale} decimal places` })
          return
        }
        if (minor === 0n) {
          form.setError('amount', { message: 'Enter an amount' })
          return
        }
        const feeMinor = canHaveFee ? parseOptionalFee(values.fee, scale) : 0n
        if (feeMinor === null) {
          form.setError('fee', { message: `Use at most ${scale} decimal places` })
          return
        }
        if (!fx.validateDraft()) return
        setStaleEdit(false)
        save.mutate({
          // Only manual picks teach category_rules so AI guesses don't create noisy feedback loops.
          learn: categoryMode === 'manual',
          resolveAuto: categoryMode === 'auto',
          draft: {
            id: existing?.id ?? uuidv7(randomBytes(10)),
            kind: values.kind,
            accountId: values.accountId,
            asset,
            amount: minor,
            fee: feeMinor,
            feeId: options?.existingFee?.id ?? uuidv7(randomBytes(10)),
            categoryId: values.categoryId,
            occurredAt: values.occurredAt.toISOString(),
            note: values.note,
            tags: values.tags,
            rateToBase: fx.rateForSubmit,
            // Edits keep the row's original source; the RPC only sets it on insert.
            source: options?.smsImport ? 'sms' : 'manual',
            updatedAt: new Date().toISOString(),
          },
        })
      })()
      return
    }

    setSpecialError(null)
    form.clearErrors()
    const values = form.getValues()
    if (!account || !accountSel.isValid) {
      form.setError('accountId', { message: 'Pick a holding' })
      return
    }
    const scale = accountScale
    const minor = parseAmount(values.amount, scale)
    if (minor === null) {
      form.setError('amount', { message: `Use at most ${scale} decimal places` })
      return
    }
    if (minor === 0n) {
      form.setError('amount', { message: 'Enter an amount' })
      return
    }
    if (values.occurredAt.getTime() > Date.now() + 5 * 60_000) {
      form.setError('occurredAt', { message: 'Date cannot be in the future' })
      return
    }
    const feeMinor = canHaveFee ? parseOptionalFee(values.fee, scale) : 0n
    if (feeMinor === null) {
      form.setError('fee', { message: `Use at most ${scale} decimal places` })
      return
    }
    if (!fx.validateDraft()) return

    if ((subType === 'lend' || subType === 'borrow') && !selectedContactId) {
      setSpecialError('Pick a person for this loan')
      return
    }
    if ((subType === 'lend' || subType === 'borrow') && asset !== 'BDT' && asset !== 'USD') {
      setSpecialError('Loans only support BDT or USD accounts')
      return
    }
    if ((subType === 'repay_loan' || subType === 'loan_repaid') && !selectedRepayContact) {
      setSpecialError('Pick a person with an open loan')
      return
    }
    if (isCrossCurrencyLoan && (!activeLoanFx?.validateDraft() || !activeLoanFx.effectiveRate)) {
      setSpecialError('Enter a valid USD/BDT exchange rate for this cross-currency loan')
      return
    }
    if (subType === 'disburse' && !selectedReceivable) {
      setSpecialError(`Pick a ${asset} receivable to disburse`)
      return
    }
    if (subType === 'receivable_receipt' && !selectedReceivable) {
      setSpecialError(`Pick a pending ${asset} receivable`)
      return
    }

    const input: SpecialSubmitInput = {
      subType,
      accountId: values.accountId,
      asset,
      amount: minor,
      fee: feeMinor,
      occurredAt: values.occurredAt.toISOString(),
      note: values.note.trim(),
      rateToBase: fx.rateForSubmit,
      loanRateToBase: activeLoanFx?.effectiveRate ?? null,
    }

    if ((subType === 'repay_loan' || subType === 'loan_repaid') && selectedRepayContact) {
      const plan = allocateCrossCurrencyContactRepayment(
        selectedRepayContact.loans,
        minor,
        asset,
        selectedRepayContact.asset,
        activeLoanFx?.effectiveRate,
      )
      const lastLeg = plan[plan.length - 1]
      const lastLoan = lastLeg
        ? selectedRepayContact.loans.find((l) => l.id === lastLeg.loanId)
        : undefined
      if (lastLeg && lastLoan) {
        const evalRes = evaluateCloseLoanPrompt(
          lastLoan.remaining,
          lastLeg.loanAmount,
          lastLoan.direction,
        )
        if (evalRes.shouldPromptClose) {
          setPendingClose({
            input,
            shortfallLabel: formatMoney(evalRes.shortfall, lastLoan.asset, lastLoan.scale),
          })
          return
        }
      }
    }

    saveSpecial.mutate(input)
  }

  const autoHint = useMemo(() => {
    if (categoryMode !== 'auto') return null
    const hints: Record<AutoCategoryStatus, string> = {
      idle: 'Type a note to detect the category with AI.',
      detecting: 'Detecting category…',
      ai: 'Picked by AI from your note. Tap another to change it.',
      disabled: 'Cloud AI is off in Settings, so Auto uses Other. Pick a category below.',
      limited: 'Daily AI limit reached, so Auto uses Other. Pick a category below.',
      unavailable: 'AI unavailable right now, so Auto uses Other. Pick a category below.',
      fallback: 'No match yet, so it goes under Other. Pick a category below.',
    }
    return hints[auto.status]
  }, [categoryMode, auto.status])

  const isDetectingCategory = categoryMode === 'auto' && auto.isDetecting
  const autoDetectedName =
    categoryMode === 'auto' && !isDetectingCategory && note.trim().length > 0
      ? (category?.name ?? null)
      : null

  return {
    form,
    kind,
    setKind: (next: EntryKind) => {
      if (next === kind) return
      form.setValue('kind', next)
      setSubType('regular')
      setSpecialError(null)
      setSelectedRepayGroupKey('')
      setSelectedReceivableId('')
      setSelectedDisbursementItemId('')
      // A manual category of the other kind can't be kept; auto re-picks by itself.
      if (categoryMode === 'manual' && category && category.kind !== next) {
        form.setValue('categoryId', '')
      }
    },
    canSwitchSubType: !existing,
    isRegular,
    subType,
    setSubType: (next: EntrySubType) => {
      setSubType(next)
      setSpecialError(null)
      setSelectedRepayGroupKey('')
      setSelectedReceivableId('')
      setSelectedDisbursementItemId('')
    },
    subTypeOptions: kind === 'expense' ? EXPENSE_SUBTYPE_OPTIONS : INCOME_SUBTYPE_OPTIONS,
    amountLabel: formatTypedAmount(amount, asset),
    parsedAmountMinor,
    accountScale,
    fx,
    pressKey: (key: AmountKey) =>
      form.setValue('amount', applyAmountKey(amount, key, accountScale), {
        shouldValidate: form.formState.isSubmitted,
      }),
    fillAmountMinor: (minor: bigint) =>
      form.setValue('amount', toTypedAmount(minor, accountScale), { shouldValidate: false }),
    decimalDisabled: accountScale === 0,
    accountOptions,
    accountId,
    asset: accountSel.isValid ? asset : '',
    canHaveFee,
    pickAccount: (id: string, nextAsset?: string) => {
      setAccountManuallyPicked(true)
      form.setValue('accountId', id, { shouldValidate: true })
      form.setValue('asset', nextAsset ?? '')
      setSelectedReceivableId('')
      setSelectedDisbursementItemId('')
      setSpecialError(null)
    },
    accountHint:
      !existing && !accountManuallyPicked && predictedAccount
        ? 'Matched from similar past entries. Tap another to change.'
        : null,
    categoryOptions,
    categoryId,
    category,
    pickCategory: (id: string) => {
      setCategoryMode('manual')
      form.setValue('categoryId', id, { shouldValidate: true })
    },
    categoryMode,
    switchToAuto: () => setCategoryMode('auto'),
    isDetectingCategory,
    autoDetectedName,
    autoHint,
    categoryExpanded,
    showAllCategories,
    toggleAllCategories: () => setShowAllCategories((v) => !v),
    occurredAt,
    occurredAtLabel: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    setOccurredAt: (date: Date) => form.setValue('occurredAt', date, { shouldValidate: true }),
    maxDate: new Date(),
    tagInput,
    tags,
    matchingRecurring,
    linkedRecurringRuleId,
    setLinkedRecurringRuleId: (id: string) => {
      setLinkedRecurringRuleId(id)
      if (id) {
        setRepeatEnabled(false)
        setDisburseEnabled(false)
      }
    },
    canRepeat: isRegular && !existing && !disburseEnabled && !linkedRecurringRuleId,
    repeatEnabled,
    setRepeatEnabled: (next: boolean) => {
      setRepeatEnabled(next)
      if (next) {
        setDisburseEnabled(false)
      }
    },
    repeatFreq,
    setRepeatFreq,
    repeatMode,
    setRepeatMode,
    canSplit:
      isRegular &&
      !existing &&
      !linkedRecurringRuleId &&
      kind === 'expense' &&
      (asset === 'BDT' || asset === 'USD'),
    splitState,
    setSplitState: (next: SplitBillState) => {
      setSplitState(next)
      setSpecialError(null)
    },
    canDisburse:
      isRegular &&
      !existing &&
      !linkedRecurringRuleId &&
      kind === 'income' &&
      (asset === 'BDT' || asset === 'USD'),
    disburseEnabled,
    setDisburseEnabled: (next: boolean) => {
      setDisburseEnabled(next)
      if (next) setRepeatEnabled(false)
      setSpecialError(null)
    },
    disburseMode,
    setDisburseMode,
    disburseLumpAmount,
    setDisburseLumpAmount,
    disburseLumpName,
    setDisburseLumpName,
    disburseItems,
    setDisburseItems,
    disbursePayNow,
    setDisbursePayNow,
    disbursePayAccountId,
    setDisbursePayAccountId,
    contacts: liveContacts,
    selectedContactId,
    selectedContact: liveContacts.find((c) => c.id === selectedContactId) ?? null,
    setSelectedContactId: (id: string) => {
      setSelectedContactId(id)
      setSpecialError(null)
    },
    loanDueAt,
    setLoanDueAt,
    matchingLoans,
    matchingLoanContacts: displayLoanContacts,
    selectedRepayGroupKey,
    selectedRepayContact,
    selectedRepayRemainingInAccountAsset,
    isCrossCurrencyLoan,
    loanFx: asset === BASE_CURRENCY && isCrossCurrencyLoan ? loanFx : null,
    crossCurrencyLoanCreditLabel,
    setSelectedRepayGroupKey: (key: string) => {
      setSelectedRepayGroupKey(key)
      setSpecialError(null)
    },
    matchingReceivables,
    selectedReceivableId,
    selectedReceivable,
    setSelectedReceivableId: (id: string) => {
      setSelectedReceivableId(id)
      setSelectedDisbursementItemId('')
      setSpecialError(null)
    },
    matchingDisburseItems,
    selectedDisbursementItemId,
    selectedDisburseItem,
    setSelectedDisbursementItemId: (id: string) => {
      setSelectedDisbursementItemId(id)
      setSpecialError(null)
    },
    pendingClose,
    confirmPendingClose: (closeLoan: boolean) => {
      if (!pendingClose) return
      const next = { ...pendingClose.input, closeLoan }
      setPendingClose(null)
      saveSpecial.mutate(next)
    },
    submit,
    isSubmitting: save.isPending || saveSpecial.isPending,
    isLoading: accounts.isPending || categories.isPending,
    error: staleEdit
      ? 'This entry was changed on another device. Go back and open it again.'
      : specialError
        ? specialError
        : save.error
          ? errorMessage(save.error)
          : saveSpecial.error
            ? errorMessage(saveSpecial.error)
            : null,
    canDelete: Boolean(existing),
    // The row leaves the lists optimistically and the Undo toast is app-wide, so go back now.
    remove: () => {
      if (!existing) return
      deletion.remove(existing.id).catch(() => {})
      router.back(ROUTES.activity)
    },
    isDeleting: deletion.isPending,
  }
}

export type TransactionEditor = ReturnType<typeof useTransactionEditor>
