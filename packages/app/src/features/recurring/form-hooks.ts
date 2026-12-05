import {
  applyAmountKey,
  dayKey,
  dayStart,
  describeRecurringSchedule,
  formatDayHeading,
  formatShortDueDate,
  formatTypedAmount,
  parseAmount,
  recurringRuleFormSchema,
  toTypedAmount,
  uuidv7,
  weekdayOfDay,
  type AmountKey,
  type DayKey,
  type EntryKind,
  type RecurringFreq,
  type RecurringIntervalUnit,
  type RecurringMode,
  type RecurringRuleFormInput,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { RecurringRule, RecurringRuleDraft } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import {
  defaultNonPortfolioAccountId,
  resolveAccountSelection,
  useAccounts,
  type Account,
} from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useAutoCategory, useCategories, useExpandedCategories } from '../categories/hooks'
import { useTagInput } from '../tags/hooks'
import { useToast } from '../toast/toast'
import { quickCategories, useQuickAddDefaults } from '../transactions/hooks'
import type { CategoryMode } from '../transactions/form-hooks'
import {
  useConfirmRecurring,
  useInvalidateRecurring,
  useSkipRecurring,
  type RecurringRuleItem,
} from './hooks'

const QUICK_CATEGORY_COUNT = 8

export type RecurringPresetKey = 'rent' | 'electricity' | 'internet' | 'subscriptions' | 'salary'

export const RECURRING_PRESETS: Record<
  RecurringPresetKey,
  {
    title: string
    kind: EntryKind
    note: string
    freq: RecurringFreq
    mode: RecurringMode
    byMonthday: number
    categoryNames: string[]
  }
> = {
  rent: {
    title: 'House rent',
    kind: 'expense',
    note: 'House rent',
    freq: 'monthly',
    mode: 'confirm',
    byMonthday: 1,
    categoryNames: ['Rent', 'Housing'],
  },
  electricity: {
    title: 'Electricity bill',
    kind: 'expense',
    note: 'Electricity bill',
    freq: 'monthly',
    mode: 'confirm',
    byMonthday: 5,
    categoryNames: ['Electricity', 'Bills & Utilities'],
  },
  internet: {
    title: 'Internet / Wi-Fi',
    kind: 'expense',
    note: 'Internet / Wi-Fi',
    freq: 'monthly',
    mode: 'auto',
    byMonthday: 1,
    categoryNames: ['Internet', 'Bills & Utilities'],
  },
  subscriptions: {
    title: 'Subscriptions',
    kind: 'expense',
    note: 'Subscription',
    freq: 'monthly',
    mode: 'auto',
    byMonthday: 1,
    categoryNames: ['Subscriptions'],
  },
  salary: {
    title: 'Monthly salary',
    kind: 'income',
    note: 'Monthly salary',
    freq: 'monthly',
    mode: 'confirm',
    byMonthday: 1,
    categoryNames: ['Salary'],
  },
}

export function getRecurringPreset(presetKey?: string) {
  return presetKey && presetKey in RECURRING_PRESETS
    ? RECURRING_PRESETS[presetKey as RecurringPresetKey]
    : null
}

function initialValues(
  existing: RecurringRule | null,
  scale: number,
  presetKey?: string,
): RecurringRuleFormInput {
  const today = dayKey(new Date())
  if (!existing) {
    const preset = getRecurringPreset(presetKey)
    const dayNum = Number(today.slice(8, 10)) || 1
    return {
      kind: preset?.kind ?? 'expense',
      amount: '',
      accountId: '',
      categoryId: '',
      note: preset?.note ?? '',
      tags: [],
      freq: preset?.freq ?? 'monthly',
      intervalUnit: 'month',
      intervalCount: 1,
      byWeekday: [weekdayOfDay(today)],
      byMonthday: preset?.byMonthday ?? dayNum,
      nextDueDate: today,
      mode: preset?.mode ?? 'confirm',
      remindDaysBefore: 1,
      endKind: 'never',
      endsAt: null,
      remainingOccurrences: null,
    }
  }

  const endKind =
    existing.endsAt !== null
      ? 'on_date'
      : existing.remainingOccurrences !== null
        ? 'after_count'
        : 'never'

  return {
    kind: existing.kind,
    amount: toTypedAmount(existing.amount, scale),
    accountId: existing.accountId,
    categoryId: existing.categoryId,
    note: existing.note,
    tags: existing.tags,
    freq: existing.freq,
    intervalUnit: existing.intervalUnit,
    intervalCount: existing.intervalCount,
    byWeekday: existing.byWeekday ?? [weekdayOfDay(existing.nextDueDate)],
    byMonthday: existing.byMonthday,
    nextDueDate: existing.nextDueDate,
    mode: existing.mode,
    remindDaysBefore: existing.remindDaysBefore,
    endKind,
    endsAt: existing.endsAt,
    remainingOccurrences: existing.remainingOccurrences,
  }
}

/** Shared form state for creating and editing a recurring rule (F10). */
export function useRecurringEditor(existing: RecurringRule | null, options?: { preset?: string }) {
  const router = useAppRouter()
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidateRecurring = useInvalidateRecurring()
  const accounts = useAccounts()
  const categories = useCategories()
  const defaults = useQuickAddDefaults()

  const [showAllCategories, setShowAllCategories] = useState(false)
  const [categoryMode, setCategoryMode] = useState<CategoryMode>(existing ? 'manual' : 'auto')
  const [selectedAsset, setSelectedAsset] = useState<string>(existing?.asset ?? '')

  const existingAccount = accounts.data?.find((a) => a.id === existing?.accountId)
  const existingScale =
    (existing
      ? existingAccount?.holdings.find((h) => h.asset === existing.asset)?.scale
      : undefined) ??
    existingAccount?.scale ??
    2
  const form = useZodForm(
    recurringRuleFormSchema,
    initialValues(existing, existingScale, options?.preset),
  )

  const values = form.watch()
  const auto = useAutoCategory(values.note, values.kind, categoryMode === 'auto')

  useEffect(() => {
    if (categoryMode !== 'auto') return
    const next = auto.categoryId ?? ''
    if (form.getValues('categoryId') !== next) {
      form.setValue('categoryId', next, { shouldValidate: form.formState.isSubmitted })
    }
  }, [categoryMode, auto.categoryId, form])

  const accountOptions = useMemo(
    () => (accounts.data ?? []).filter((a) => !a.archived || a.id === existing?.accountId),
    [accounts.data, existing?.accountId],
  )
  const account: Account | undefined = accountOptions.find((a) => a.id === values.accountId)
  const accountSel = resolveAccountSelection(account, selectedAsset)
  const asset = accountSel.asset
  const scale = accountSel.scale

  // Default to last used non-portfolio account when creating.
  const pickedDefaultAccount = useRef(false)
  useEffect(() => {
    if (existing || pickedDefaultAccount.current || form.getValues('accountId') || !accounts.data) {
      return
    }
    const fallback = defaultNonPortfolioAccountId(accounts.data, defaults.data?.accountId)
    if (fallback) {
      pickedDefaultAccount.current = true
      const acc = accounts.data.find((a) => a.id === fallback)
      form.setValue('accountId', fallback)
      setSelectedAsset(acc?.asset ?? '')
    }
  }, [existing, form, accounts.data, defaults.data?.accountId])

  // Preselect the matching category when opened from a quick starter preset.
  const presetCategoryApplied = useRef(false)
  useEffect(() => {
    const preset = getRecurringPreset(options?.preset)
    if (existing || presetCategoryApplied.current || !preset || !categories.data) return
    presetCategoryApplied.current = true
    const all = Array.from(categories.data.byId.values()).filter(
      (c) => !c.archived && c.kind === preset.kind,
    )
    for (const targetName of preset.categoryNames) {
      const match = all.find((c) => c.name.toLowerCase() === targetName.toLowerCase())
      if (match) {
        setCategoryMode('manual')
        form.setValue('categoryId', match.id)
        break
      }
    }
  }, [existing, options?.preset, categories.data, form])

  const categoryOptions = useMemo(
    () => ({
      quick: quickCategories(categories.data, defaults.data, values.kind, QUICK_CATEGORY_COUNT),
      groups: categories.data?.groups[values.kind] ?? [],
    }),
    [categories.data, defaults.data, values.kind],
  )

  const category = categories.data?.byId.get(values.categoryId)
  const categoryExpanded = useExpandedCategories(category?.parentId)
  const tagInput = useTagInput(values.tags, (next) =>
    form.setValue('tags', next, { shouldDirty: true }),
  )

  const schedulePreview = useMemo(() => {
    const desc = describeRecurringSchedule(
      {
        freq: values.freq,
        intervalUnit: values.intervalUnit,
        intervalCount: values.intervalCount,
        byWeekday: values.byWeekday,
        byMonthday: values.byMonthday,
      },
      values.nextDueDate as DayKey,
    )
    const nextLabel = formatShortDueDate(values.nextDueDate as DayKey)
    const modeLabel = values.mode === 'auto' ? 'Auto-posts' : 'Remind & confirm'
    return `${desc} · Next: ${nextLabel} · ${modeLabel}`
  }, [
    values.freq,
    values.intervalUnit,
    values.intervalCount,
    values.byWeekday,
    values.byMonthday,
    values.nextDueDate,
    values.mode,
  ])

  const save = useMutation({
    mutationFn: async ({
      draft,
      resolveAuto,
    }: {
      draft: RecurringRuleDraft
      resolveAuto: boolean
    }) => {
      let resolvedCategoryId = draft.categoryId
      if (resolveAuto) {
        const picked = await auto.resolveNow(draft.note, draft.kind)
        if (picked) resolvedCategoryId = picked
      }
      const ok = await ledger.saveRecurringRule({ ...draft, categoryId: resolvedCategoryId })
      if (!ok) throw new Error('This rule was updated elsewhere. Refresh and try again.')
    },
    onSuccess: async () => {
      haptics.success()
      await invalidateRecurring()
      toast.show({ message: existing ? 'Recurring rule updated' : 'Recurring rule created' })
      router.back(existing ? ROUTES.recurringDetail(existing.id) : ROUTES.recurring)
    },
  })

  const submit = () =>
    void form.handleSubmit((v) => {
      if (!account || !accountSel.isValid) {
        form.setError('accountId', { message: 'Pick a holding' })
        return
      }
      const minor = parseAmount(v.amount, scale)
      if (minor === null) {
        form.setError('amount', { message: `Use at most ${scale} decimal places` })
        return
      }
      if (minor <= 0n) {
        form.setError('amount', { message: 'Enter an amount' })
        return
      }
      const now = new Date().toISOString()
      const draft: RecurringRuleDraft = {
        id: existing?.id ?? uuidv7(randomBytes(10)),
        kind: v.kind,
        accountId: v.accountId,
        asset,
        amount: minor,
        categoryId: v.categoryId,
        note: v.note.trim(),
        tags: v.tags,
        freq: v.freq,
        intervalUnit:
          v.freq === 'custom'
            ? v.intervalUnit
            : v.freq === 'daily'
              ? 'day'
              : v.freq === 'weekly'
                ? 'week'
                : v.freq === 'monthly'
                  ? 'month'
                  : 'year',
        intervalCount: v.freq === 'custom' ? v.intervalCount : 1,
        byWeekday:
          v.freq === 'weekly' || (v.freq === 'custom' && v.intervalUnit === 'week')
            ? v.byWeekday
            : null,
        byMonthday:
          v.freq === 'monthly' || (v.freq === 'custom' && v.intervalUnit === 'month')
            ? v.byMonthday
            : null,
        nextDueDate: v.nextDueDate as DayKey,
        mode: v.mode,
        remindDaysBefore: v.remindDaysBefore,
        endsAt: v.endKind === 'on_date' ? ((v.endsAt as DayKey | null) ?? null) : null,
        remainingOccurrences: v.endKind === 'after_count' ? (v.remainingOccurrences ?? 12) : null,
        updatedAt: now,
      }
      save.mutate({ draft, resolveAuto: categoryMode === 'auto' })
    })()

  function pressKey(key: AmountKey) {
    const next = applyAmountKey(form.getValues('amount'), key, scale)
    form.setValue('amount', next, { shouldValidate: form.formState.isSubmitted })
  }

  function setKind(next: EntryKind) {
    if (next === form.getValues('kind')) return
    form.setValue('kind', next)
    form.setValue('categoryId', '')
    setCategoryMode('auto')
  }

  function pickAccount(id: string, nextAsset?: string) {
    form.setValue('accountId', id, { shouldValidate: form.formState.isSubmitted })
    setSelectedAsset(nextAsset ?? '')
  }

  function pickCategory(id: string) {
    setCategoryMode('manual')
    form.setValue('categoryId', id, { shouldValidate: true })
  }

  function switchToAuto() {
    setCategoryMode('auto')
  }

  function setFreq(next: RecurringFreq) {
    form.setValue('freq', next)
    if (next !== 'custom') {
      form.setValue('intervalCount', 1)
      form.setValue(
        'intervalUnit',
        next === 'daily'
          ? 'day'
          : next === 'weekly'
            ? 'week'
            : next === 'monthly'
              ? 'month'
              : 'year',
      )
    }
  }

  function setIntervalUnit(unit: RecurringIntervalUnit) {
    form.setValue('intervalUnit', unit)
  }

  function setIntervalCount(count: number) {
    form.setValue('intervalCount', Math.max(1, Math.min(365, count)))
  }

  function toggleWeekday(day: number) {
    const curr = form.getValues('byWeekday')
    const exists = curr.includes(day)
    if (exists && curr.length === 1) return // keep at least one weekday selected
    const next = exists ? curr.filter((d) => d !== day) : [...curr, day].sort((a, b) => a - b)
    form.setValue('byWeekday', next)
  }

  function setLastDayOfMonth(enabled: boolean) {
    if (enabled) {
      form.setValue('byMonthday', -1)
    } else {
      const dayNum = Number(form.getValues('nextDueDate').slice(8, 10)) || 1
      form.setValue('byMonthday', dayNum)
    }
  }

  function setNextDueDate(date: Date) {
    const key = dayKey(date)
    form.setValue('nextDueDate', key, { shouldValidate: true })
    if (form.getValues('byMonthday') !== -1) {
      form.setValue('byMonthday', Number(key.slice(8, 10)) || 1)
    }
  }

  function setEndsAt(date: Date) {
    form.setValue('endsAt', dayKey(date), { shouldValidate: true })
  }

  return {
    form,
    values,
    isLoading: accounts.isPending || categories.isPending,
    isSubmitting: save.isPending,
    error: save.error ? errorMessage(save.error) : null,
    amountLabel: formatTypedAmount(values.amount, asset),
    decimalDisabled: scale === 0,
    asset: accountSel.isValid ? asset : '',
    accountOptions,
    categoryOptions,
    category,
    categoryMode,
    categoryExpanded,
    autoDetectedName:
      categoryMode === 'auto' && !auto.isDetecting && values.note.trim().length > 0
        ? (category?.name ?? null)
        : null,
    isDetectingCategory: auto.isDetecting,
    showAllCategories,
    toggleAllCategories: () => setShowAllCategories((v) => !v),
    tagInput,
    schedulePreview,
    nextDueDateObj: dayStart(values.nextDueDate as DayKey),
    nextDueDateLabel: formatDayHeading(values.nextDueDate as DayKey),
    endsAtDateObj: values.endsAt
      ? dayStart(values.endsAt as DayKey)
      : dayStart(values.nextDueDate as DayKey),
    endsAtLabel: values.endsAt ? formatShortDueDate(values.endsAt as DayKey) : 'Pick end date',
    pressKey,
    setKind,
    pickAccount,
    pickCategory,
    switchToAuto,
    setFreq,
    setIntervalUnit,
    setIntervalCount,
    toggleWeekday,
    setLastDayOfMonth,
    setNextDueDate,
    setEndsAt,
    submit,
  }
}

export type RecurringEditor = ReturnType<typeof useRecurringEditor>

/** State for the 1-tap Confirm Bill bottom sheet (supports variable bill amount edits & skip). */
export function useConfirmBillSheet() {
  const accounts = useAccounts()
  const confirm = useConfirmRecurring()
  const skip = useSkipRecurring()

  const [rule, setRule] = useState<RecurringRuleItem | null>(null)
  const [amountText, setAmountText] = useState('')
  const [accountId, setAccountId] = useState('')
  const [selectedAsset, setSelectedAsset] = useState('')
  const [note, setNote] = useState('')
  const [occurredAt, setOccurredAt] = useState<Date>(() => new Date())
  const [error, setError] = useState<string | null>(null)

  const accountOptions = useMemo(
    () => (accounts.data ?? []).filter((a) => !a.archived || a.id === rule?.accountId),
    [accounts.data, rule?.accountId],
  )
  const selectedAccount = accountOptions.find((a) => a.id === accountId)
  const sel = resolveAccountSelection(selectedAccount, selectedAsset)
  const scale = selectedAccount ? sel.scale : (rule?.accountScale ?? 2)
  const asset = selectedAccount ? sel.asset : (rule?.asset ?? 'BDT')

  function open(item: RecurringRuleItem) {
    setRule(item)
    setAmountText(toTypedAmount(item.amount, item.accountScale))
    setAccountId(item.accountId)
    setSelectedAsset(item.asset)
    setNote(item.note)
    setOccurredAt(new Date())
    setError(null)
  }

  function close() {
    if (confirm.isPending || skip.isPending) return
    setRule(null)
    setError(null)
  }

  function handleConfirm() {
    if (!rule) return
    const minor = parseAmount(amountText, scale)
    if (minor === null || minor <= 0n) {
      setError('Enter a valid amount')
      return
    }
    if (!accountId || !sel.isValid) {
      setError('Pick an account holding')
      return
    }
    const cleanNote = note.trim()
    if (!cleanNote) {
      setError('Add a note')
      return
    }
    setError(null)
    confirm.mutate(
      {
        ruleId: rule.id,
        amount: minor,
        accountId,
        asset,
        occurredAt: occurredAt.toISOString(),
        note: cleanNote,
        rateToBase: null,
      },
      { onSuccess: () => setRule(null) },
    )
  }

  function handleSkip() {
    if (!rule) return
    skip.mutate({ ruleId: rule.id, note: rule.note }, { onSuccess: () => setRule(null) })
  }

  return {
    rule,
    open,
    close,
    amountText,
    setAmountText,
    accountId,
    selectedAsset: sel.isValid ? asset : '',
    pickAccount: (id: string, nextAsset?: string) => {
      setAccountId(id)
      setSelectedAsset(nextAsset ?? '')
    },
    accountOptions,
    asset,
    note,
    setNote,
    occurredAt,
    setOccurredAt,
    occurredAtLabel: formatDayHeading(dayKey(occurredAt)),
    error,
    isConfirming: confirm.isPending,
    isSkipping: skip.isPending,
    handleConfirm,
    handleSkip,
  }
}

export type ConfirmBillSheetModel = ReturnType<typeof useConfirmBillSheet>
