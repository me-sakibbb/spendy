import {
  applyAmountKey,
  baseRate,
  canHaveTransactionFee,
  computeNextDueDate,
  dayKey,
  ENTRY_KIND_LABELS,
  ENTRY_KINDS,
  formatDayHeading,
  formatTime,
  formatTypedAmount,
  isEntryKind,
  noteKeywords,
  parseAmount,
  parseOptionalFee,
  predictAccountFromNote,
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
import {
  buildDisbursementDrafts,
  resolveDisbursementContacts,
  type DisbursementEditorItem,
} from '../receivables/components'
import {
  createInitialSplitState,
  resolveSplitShares,
  type SplitBillState,
} from '../splits/components'
import { useTagInput } from '../tags/hooks'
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
  const auto = useAutoCategory(note, kind, categoryMode === 'auto')

  // In auto mode the form's category follows AI detection (and the type).
  useEffect(() => {
    if (categoryMode !== 'auto') return
    const next = auto.categoryId ?? ''
    if (form.getValues('categoryId') !== next) {
      form.setValue('categoryId', next, { shouldValidate: form.formState.isSubmitted })
    }
  }, [categoryMode, auto.categoryId, form])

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
  const canHaveFee = canHaveTransactionFee(account?.type, kind === 'expense')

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
  const parsedAmountMinor = parseAmount(amount, accountScale)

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

  // Prefill from a pending SMS / app-notification / connector import (once per import id).
  const smsPrefillAppliedRef = useRef<string | null>(null)
  useEffect(() => {
    const sms = options?.smsImport
    if (existing || !sms || smsPrefillAppliedRef.current === sms.id || !accounts.data) return
    smsPrefillAppliedRef.current = sms.id

    const nextKind: EntryKind = sms.kind === 'income' ? 'income' : 'expense'
    form.setValue('kind', nextKind)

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
    if (sms.categoryId) {
      setCategoryMode('manual')
      form.setValue('categoryId', sms.categoryId)
    }
  }, [existing, options?.smsImport, accounts.data, form])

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

      const applied = await ledger.saveTransaction({ ...draft, categoryId: resolvedCategoryId })
      await createRecurringRuleIfEnabled(applied, resolvedCategoryId)
      if (applied && options?.smsImport) {
        await ledger.markSmsImportConfirmed(options.smsImport.id, draft.id, draft.updatedAt)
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

  const submit = () =>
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
      // A manual category of the other kind can't be kept; auto re-picks by itself.
      if (categoryMode === 'manual' && category && category.kind !== next) {
        form.setValue('categoryId', '')
      }
    },
    amountLabel: formatTypedAmount(amount, asset),
    parsedAmountMinor,
    accountScale,
    fx,
    pressKey: (key: AmountKey) =>
      form.setValue('amount', applyAmountKey(amount, key, accountScale), {
        shouldValidate: form.formState.isSubmitted,
      }),
    decimalDisabled: accountScale === 0,
    accountOptions,
    accountId,
    asset: accountSel.isValid ? asset : '',
    canHaveFee,
    pickAccount: (id: string, nextAsset?: string) => {
      setAccountManuallyPicked(true)
      form.setValue('accountId', id, { shouldValidate: true })
      form.setValue('asset', nextAsset ?? '')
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
    canRepeat: !existing && !disburseEnabled,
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
    canSplit: !existing && kind === 'expense' && (asset === 'BDT' || asset === 'USD'),
    splitState,
    setSplitState: (next: SplitBillState) => {
      setSplitState(next)
      setSpecialError(null)
    },
    canDisburse: !existing && kind === 'income' && (asset === 'BDT' || asset === 'USD'),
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
    contacts: contactsQuery.data ?? [],
    submit,
    isSubmitting: save.isPending,
    isLoading: accounts.isPending || categories.isPending,
    error: staleEdit
      ? 'This entry was changed on another device. Go back and open it again.'
      : specialError
        ? specialError
        : save.error
          ? errorMessage(save.error)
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
