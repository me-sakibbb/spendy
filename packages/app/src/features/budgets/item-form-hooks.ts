import {
  applyAmountKey,
  BASE_CURRENCY,
  budgetLimit,
  childBudgetOverflow,
  FIAT_CURRENCIES,
  formatMonthLabel,
  formatTypedAmount,
  parseAmount,
  shiftMonth,
  suggestBudgets,
  SUGGESTION_MAX_MONTHS,
  toTypedAmount,
  uuidv7,
  type AmountKey,
  type EntryKind,
} from '@spendy/core'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { Budget } from '../../data/ledger'
import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import {
  useAutoCategory,
  useCategories,
  useExpandedCategories,
  type AutoCategoryStatus,
} from '../categories/hooks'
import { useSelectedMonth, useToday } from '../month/hooks'
import { useToast } from '../toast/toast'
import { quickCategories, useQuickAddDefaults } from '../transactions/hooks'
import {
  expenseCategoryRefs,
  formatBdt,
  useBudgetItems,
  useBudgets,
  useDeleteBudgetItem,
  useSaveBudgetItems,
  useSpending,
} from './hooks'

const SCALE = FIAT_CURRENCIES.BDT.scale
const QUICK_CATEGORY_COUNT = 8

type CategoryMode = 'auto' | 'manual'

function parsePositiveBigInt(raw: string | undefined): bigint | null {
  if (!raw) return null
  try {
    const val = BigInt(raw)
    return val > 0n ? val : null
  } catch {
    return null
  }
}

/**
 * Form state for the full-screen Add / Edit Planned Budget Item screen (`/budgets/add`, F18).
 * Only collects kind (expense/income), amount, optional title (note), and category.
 */
export function useBudgetItemForm() {
  const router = useAppRouter()
  const { month } = useSelectedMonth({ allowFuture: true })
  const today = useToday()
  const { randomBytes } = useServices()
  const toast = useToast()

  const kindParam = useSearchParam('kind')
  const categoryParam = useSearchParam('categoryId')
  const amountParam = useSearchParam('amount')
  const itemIdParam = useSearchParam('itemId')

  const isEdit = Boolean(itemIdParam)
  const suggestionAnchor = month > today.month ? today.month : month

  const categories = useCategories()
  const defaults = useQuickAddDefaults()
  const budgets = useBudgets(month)
  const budgetItems = useBudgetItems(month)
  const spending = useSpending(shiftMonth(suggestionAnchor, -SUGGESTION_MAX_MONTHS), month)
  const save = useSaveBudgetItems()
  const deleteItem = useDeleteBudgetItem()
  const expanded = useExpandedCategories()

  const initialKind: EntryKind = kindParam === 'income' ? 'income' : 'expense'
  const initialAmountBigInt = parsePositiveBigInt(amountParam)

  const [kind, setKindState] = useState<EntryKind>(initialKind)
  const [categoryMode, setCategoryMode] = useState<CategoryMode>(
    isEdit || categoryParam ? 'manual' : 'auto',
  )
  const [showAllCategories, setShowAllCategories] = useState(false)
  const [categoryId, setCategoryId] = useState<string | null>(categoryParam ?? null)
  const [amount, setAmount] = useState<string>(
    initialAmountBigInt ? toTypedAmount(initialAmountBigInt, SCALE) : '',
  )
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)

  const auto = useAutoCategory(title, kind, categoryMode === 'auto')

  useEffect(() => {
    if (categoryMode !== 'auto') return
    setCategoryId(auto.categoryId ?? null)
  }, [categoryMode, auto.categoryId])

  const editingItem = useMemo(
    () =>
      itemIdParam
        ? (budgetItems.data?.items.find((item) => item.id === itemIdParam) ?? null)
        : null,
    [itemIdParam, budgetItems.data],
  )

  const hydratedItemRef = useRef<string | null>(null)
  useEffect(() => {
    if (!editingItem) return
    const key = `${editingItem.id}:${editingItem.updatedAt}`
    if (hydratedItemRef.current === key) return
    hydratedItemRef.current = key
    setKindState(editingItem.kind)
    setCategoryMode('manual')
    setCategoryId(editingItem.categoryId)
    setAmount(toTypedAmount(editingItem.amountBase, SCALE))
    setTitle(editingItem.note ?? '')
    setError(null)
  }, [editingItem])

  const categoryOptions = useMemo(
    () => ({
      quick: quickCategories(categories.data, defaults.data, kind, QUICK_CATEGORY_COUNT),
      groups: categories.data?.groups[kind] ?? [],
    }),
    [categories.data, defaults.data, kind],
  )

  const category = categoryId ? categories.data?.byId.get(categoryId) : undefined

  const autoHint = useMemo(() => {
    if (categoryMode !== 'auto') return null
    const hints: Record<AutoCategoryStatus, string> = {
      idle: 'Type a title to detect the category with AI.',
      detecting: 'Detecting category…',
      ai: 'Picked by AI from your title. Tap another to change it.',
      disabled: 'Cloud AI is off in Settings, so Auto uses Other. Pick a category below.',
      limited: 'Daily AI limit reached, so Auto uses Other. Pick a category below.',
      unavailable: 'AI unavailable right now, so Auto uses Other. Pick a category below.',
      fallback: 'No match yet, so it goes under Other. Pick a category below.',
    }
    return hints[auto.status]
  }, [categoryMode, auto.status])

  const isDetectingCategory = categoryMode === 'auto' && auto.isDetecting
  const autoDetectedName =
    categoryMode === 'auto' && !isDetectingCategory && title.trim().length > 0
      ? (category?.name ?? null)
      : null

  const suggestions = useMemo(() => {
    if (!categories.data || !spending.data) return []
    const refs = expenseCategoryRefs(categories.data)
    return suggestBudgets({
      month: suggestionAnchor,
      history: spending.data,
      categories: refs,
    })
  }, [categories.data, spending.data, suggestionAnchor])

  const suggestion = useMemo(
    () =>
      kind === 'expense' && categoryId
        ? suggestions.find((s) => s.categoryId === categoryId)
        : undefined,
    [kind, categoryId, suggestions],
  )

  const byKey = useMemo(
    () => new Map((budgets.data ?? []).map((b) => [b.categoryId ?? 'overall', b])),
    [budgets.data],
  )

  const amountBase = parseAmount(amount || '0', SCALE) ?? 0n

  /** Subcategory budgets would add up to more than their parent's (warned, not blocked). */
  const overflowWarning = useMemo(() => {
    if (kind !== 'expense' || !categoryId || !categories.data) return null
    const cat = categories.data.byId.get(categoryId)
    if (!cat) return null

    const oldContrib = (cid: string) =>
      editingItem && editingItem.kind === 'expense' && editingItem.categoryId === cid
        ? editingItem.amountBase
        : 0n
    const newContrib = (cid: string) => (cid === categoryId ? amountBase : 0n)

    const parentId = cat.parentId ?? null
    const parentKey = parentId ?? categoryId
    const parentBudget = byKey.get(parentKey)
    const childIds = new Set(
      categories.data.all.filter((c) => c.parentId === parentKey).map((c) => c.id),
    )

    const projectedLimit = (cid: string, current?: Budget) =>
      (current?.amountBase ?? 0n) -
      oldContrib(cid) +
      newContrib(cid) +
      (current?.rolloverBase ?? 0n)

    const childLimits: bigint[] = []
    for (const cid of childIds) {
      const b = byKey.get(cid)
      const lim = projectedLimit(cid, b)
      if (lim > 0n) childLimits.push(lim)
    }

    const parentLimit = parentId
      ? parentBudget
        ? budgetLimit(parentBudget)
        : null
      : projectedLimit(parentKey, parentBudget)

    if (parentLimit === null || parentLimit <= 0n) return null
    const overflow = childBudgetOverflow(parentLimit, childLimits)
    if (overflow === 0n) return null
    const parentName = parentId
      ? (categories.data.byId.get(parentId)?.name ?? 'the parent')
      : 'this'
    return `Subcategory budgets add up to ${formatBdt(overflow)} more than ${parentName} budget.`
  }, [kind, categoryId, categories.data, editingItem, amountBase, byKey])

  async function submit() {
    if (!categoryId) {
      setError('Pick a category.')
      return
    }
    const parsed = parseAmount(amount, SCALE)
    if (parsed === null || parsed <= 0n) {
      setError('Enter an amount above zero.')
      return
    }
    setError(null)
    const cleanTitle = title.trim() || null
    try {
      await save.mutateAsync({
        month,
        drafts: [
          {
            id: editingItem?.id ?? uuidv7(randomBytes(10)),
            kind,
            categoryId,
            amountBase: parsed,
            note: cleanTitle,
            source: editingItem
              ? editingItem.source
              : suggestion && suggestion.amountBase === parsed
                ? 'suggestion'
                : 'manual',
            recurringRuleId: editingItem?.recurringRuleId,
            occurrenceCount: editingItem?.occurrenceCount,
          },
        ],
      })
      toast.show({ message: editingItem ? 'Planned item updated' : 'Planned item added' })
      router.back(ROUTES.budgetsExpense)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function remove() {
    if (!editingItem) return
    await deleteItem.remove(editingItem)
    router.back(ROUTES.budgetsExpense)
  }

  return {
    isLoading: categories.isPending || (isEdit && budgetItems.isPending),
    isEdit,
    isRecurring: Boolean(editingItem && editingItem.source === 'recurring'),
    titleText: isEdit ? 'Edit budget item' : 'New budget item',
    monthLabel: formatMonthLabel(month),

    kind,
    setKind: (next: EntryKind) => {
      if (next === kind) return
      setKindState(next)
      if (categoryMode === 'manual') {
        setCategoryId(null)
      }
      setError(null)
    },

    categoryId,
    category,
    pickCategory: (id: string) => {
      setCategoryMode('manual')
      setCategoryId(id)
      setError(null)
    },
    categoryOptions,
    categoryMode,
    switchToAuto: () => setCategoryMode('auto'),
    isDetectingCategory,
    autoDetectedName,
    autoHint,
    showAllCategories,
    toggleAllCategories: () => setShowAllCategories((v) => !v),
    expanded,

    amountLabel: formatTypedAmount(amount, BASE_CURRENCY),
    pressKey: (k: AmountKey) => setAmount((current) => applyAmountKey(current, k, SCALE)),

    title,
    setTitle,

    suggestionLabel: suggestion
      ? `Suggested ${formatBdt(suggestion.amountBase)} · ${suggestion.months} ${suggestion.months === 1 ? 'month' : 'months'}`
      : null,
    applySuggestion: () => {
      if (suggestion) setAmount(toTypedAmount(suggestion.amountBase, SCALE))
    },
    overflowWarning,

    error,
    submit: () => void submit(),
    isSaving: save.isPending,
    canRemove: Boolean(editingItem),
    remove: () => void remove(),
    isRemoving: deleteItem.isPending,
    close: () => router.back(ROUTES.budgetsExpense),
  }
}

export type BudgetItemFormModel = ReturnType<typeof useBudgetItemForm>
