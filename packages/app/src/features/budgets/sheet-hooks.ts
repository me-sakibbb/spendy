import {
  applyAmountKey,
  BASE_CURRENCY,
  budgetLimit,
  childBudgetOverflow,
  FIAT_CURRENCIES,
  formatMonthLabel,
  formatTypedAmount,
  parseAmount,
  toTypedAmount,
  uuidv7,
  type AmountKey,
  type EntryKind,
  type Month,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import type { Budget, BudgetItem, BudgetItemDraft } from '../../data/ledger'
import { useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useCategories, useExpandedCategories, type CategoryGroup } from '../categories/hooks'
import { useToast } from '../toast/toast'
import {
  formatBdt,
  formatBdtWhole,
  formatSignedBdt,
  useBudgets,
  useDeleteBudget,
  useDeleteBudgetItem,
  useSaveBudgetItems,
  useSaveBudgets,
  type BudgetRowView,
  type IncomeBudgetRowView,
  type SuggestionView,
} from './hooks'

const SCALE = FIAT_CURRENCIES.BDT.scale

// ---------------------------------------------------------------------------
// Optional manual Overall spending cap sheet (categoryId = null)
// ---------------------------------------------------------------------------

export function useOverallBudgetSheet(month: Month, suggestions: readonly SuggestionView[]) {
  const { randomBytes } = useServices()
  const toast = useToast()
  const budgets = useBudgets(month)
  const save = useSaveBudgets()
  const deleteBudget = useDeleteBudget()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)

  const existing = useMemo(
    () => (budgets.data ?? []).find((b) => b.categoryId === null),
    [budgets.data],
  )
  const suggestion = useMemo(() => suggestions.find((s) => s.categoryId === null), [suggestions])

  const close = () => {
    setOpen(false)
    setError(null)
  }

  async function submit() {
    const parsed = parseAmount(amount, SCALE)
    if (parsed === null || parsed <= 0n) {
      setError('Enter an amount above zero.')
      return
    }
    setError(null)
    try {
      await save.mutateAsync({
        month,
        drafts: [
          {
            id: existing?.id ?? uuidv7(randomBytes(10)),
            categoryId: null,
            amountBase: parsed,
            source: suggestion && suggestion.amountBase === parsed ? 'suggestion' : 'manual',
          },
        ],
      })
      close()
      toast.show({ message: existing ? 'Overall budget updated' : 'Overall budget set' })
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function remove() {
    if (!existing) return
    close()
    await deleteBudget.remove(existing)
  }

  return {
    open,
    title: 'Overall budget',
    subtitle: formatMonthLabel(month),
    startEdit: (typedAmount?: bigint) => {
      setAmount(
        typedAmount !== undefined
          ? toTypedAmount(typedAmount, SCALE)
          : existing
            ? toTypedAmount(existing.amountBase, SCALE)
            : '',
      )
      setError(null)
      setOpen(true)
    },
    close,
    amountLabel: formatTypedAmount(amount, BASE_CURRENCY),
    pressKey: (k: AmountKey) => setAmount((current) => applyAmountKey(current, k, SCALE)),
    suggestionLabel: suggestion
      ? `Suggested ${suggestion.amountLabel} · ${suggestion.basisLabel.toLowerCase()}`
      : null,
    applySuggestion: () => {
      if (suggestion) setAmount(toTypedAmount(suggestion.amountBase, SCALE))
    },
    rolloverLabel:
      existing && existing.rolloverBase !== 0n
        ? `${formatSignedBdt(existing.rolloverBase)} carried over from last month is added on top.`
        : null,
    error,
    submit: () => void submit(),
    isSaving: save.isPending,
    canRemove: Boolean(existing),
    remove: () => void remove(),
  }
}

export type OverallBudgetSheetModel = ReturnType<typeof useOverallBudgetSheet>

// ---------------------------------------------------------------------------
// Planned transaction (budget_items) multi-category builder & editor sheet
// ---------------------------------------------------------------------------

export type StagedBudgetItem = {
  id: string
  kind: EntryKind
  categoryId: string
  categoryName: string
  icon: string
  color: string
  amountBase: bigint
  amountLabel: string
  note: string | null
}

type ItemSheetMode = { mode: 'add' } | { mode: 'edit'; item: BudgetItem }

/**
 * Multi-category planned transaction builder and item editor (F18).
 * In `add` mode, users can stage multiple planned expenses/incomes across categories via
 * "Add another" and save the batch together. In `edit` mode, edits or removes one item.
 */
export function useBudgetItemSheet(month: Month, suggestions: readonly SuggestionView[]) {
  const { randomBytes } = useServices()
  const toast = useToast()
  const categories = useCategories()
  const budgets = useBudgets(month)
  const save = useSaveBudgetItems()
  const deleteItem = useDeleteBudgetItem()
  const expanded = useExpandedCategories()

  const [sheetState, setSheetState] = useState<ItemSheetMode | null>(null)
  const [kind, setKind] = useState<EntryKind>('expense')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [pickingCategory, setPickingCategory] = useState(false)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [staged, setStaged] = useState<StagedBudgetItem[]>([])
  const [error, setError] = useState<string | null>(null)

  const category = categoryId ? categories.data?.byId.get(categoryId) : undefined
  const suggestion = useMemo(
    () =>
      kind === 'expense' && categoryId
        ? suggestions.find((s) => s.categoryId === categoryId)
        : undefined,
    [kind, categoryId, suggestions],
  )

  const pickGroups = useMemo((): CategoryGroup[] => {
    return kind === 'income'
      ? (categories.data?.groups.income ?? [])
      : (categories.data?.groups.expense ?? [])
  }, [categories.data, kind])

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
    const stagedDeltaFor = (cid: string) =>
      staged
        .filter((s) => s.kind === 'expense' && s.categoryId === cid)
        .reduce((sum, s) => sum + s.amountBase, 0n)

    const editingItem = sheetState?.mode === 'edit' ? sheetState.item : null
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
      stagedDeltaFor(cid) +
      (current?.rolloverBase ?? 0n)

    const childLimits: bigint[] = []
    for (const cid of childIds) {
      const b = byKey.get(cid)
      const lim = projectedLimit(cid, b)
      if (lim > 0n) childLimits.push(lim)
    }

    const parentLimit = parentId
      ? parentBudget
        ? budgetLimit(parentBudget) + stagedDeltaFor(parentId)
        : null
      : projectedLimit(parentKey, parentBudget)

    if (parentLimit === null || parentLimit <= 0n) return null
    const overflow = childBudgetOverflow(parentLimit, childLimits)
    if (overflow === 0n) return null
    const parentName = parentId
      ? (categories.data.byId.get(parentId)?.name ?? 'the parent')
      : 'this'
    return `Subcategory budgets add up to ${formatBdt(overflow)} more than ${parentName} budget.`
  }, [kind, categoryId, categories.data, budgets.data, staged, sheetState, amountBase, byKey])

  const resetForm = (nextKind: EntryKind, nextCategoryId: string | null, typedAmount?: bigint) => {
    setKind(nextKind)
    setCategoryId(nextCategoryId)
    setPickingCategory(nextCategoryId === null)
    setAmount(typedAmount !== undefined ? toTypedAmount(typedAmount, SCALE) : '')
    setNote('')
    setError(null)
  }

  const startAdd = (preset?: {
    kind?: EntryKind
    categoryId?: string | null
    amountBase?: bigint
  }) => {
    setSheetState({ mode: 'add' })
    setStaged([])
    resetForm(preset?.kind ?? 'expense', preset?.categoryId ?? null, preset?.amountBase)
  }

  const startEdit = (item: BudgetItem) => {
    setSheetState({ mode: 'edit', item })
    setStaged([])
    setKind(item.kind)
    setCategoryId(item.categoryId)
    setPickingCategory(false)
    setAmount(toTypedAmount(item.amountBase, SCALE))
    setNote(item.note ?? '')
    setError(null)
  }

  const close = () => {
    setSheetState(null)
    setStaged([])
    setError(null)
  }

  const buildCurrentDraft = (): { draft: BudgetItemDraft; stagedView: StagedBudgetItem } | null => {
    if (!categoryId || !category) {
      setError('Pick a category.')
      return null
    }
    const parsed = parseAmount(amount, SCALE)
    if (parsed === null || parsed <= 0n) {
      setError('Enter an amount above zero.')
      return null
    }
    const cleanNote = note.trim() || null
    const id = uuidv7(randomBytes(10))
    return {
      draft: {
        id,
        kind,
        categoryId,
        amountBase: parsed,
        note: cleanNote,
        source: suggestion && suggestion.amountBase === parsed ? 'suggestion' : 'manual',
      },
      stagedView: {
        id,
        kind,
        categoryId,
        categoryName: category.name,
        icon: category.icon,
        color: category.color,
        amountBase: parsed,
        amountLabel: `${kind === 'income' ? '+' : ''}${formatBdtWhole(parsed)}`,
        note: cleanNote,
      },
    }
  }

  const addAnother = () => {
    if (sheetState?.mode !== 'add') return
    const built = buildCurrentDraft()
    if (!built) return
    setStaged((prev) => [...prev, built.stagedView])
    resetForm(kind, null)
  }

  const removeStaged = (id: string) => {
    setStaged((prev) => prev.filter((item) => item.id !== id))
  }

  async function submit() {
    if (!sheetState) return

    if (sheetState.mode === 'edit') {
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
      try {
        await save.mutateAsync({
          month,
          drafts: [
            {
              id: sheetState.item.id,
              kind,
              categoryId,
              amountBase: parsed,
              note: note.trim() || null,
              source: sheetState.item.source,
              recurringRuleId: sheetState.item.recurringRuleId,
              occurrenceCount: sheetState.item.occurrenceCount,
            },
          ],
        })
        close()
        toast.show({ message: 'Planned item updated' })
      } catch (e) {
        setError(errorMessage(e))
      }
      return
    }

    // Add mode: save all staged items + current form (if filled, or if nothing staged yet).
    const parsed = parseAmount(amount, SCALE)
    const hasCurrentInput = Boolean(categoryId && parsed !== null && parsed > 0n)
    const drafts: BudgetItemDraft[] = staged.map((s) => {
      const sug =
        s.kind === 'expense' ? suggestions.find((x) => x.categoryId === s.categoryId) : undefined
      return {
        id: s.id,
        kind: s.kind,
        categoryId: s.categoryId,
        amountBase: s.amountBase,
        note: s.note,
        source: sug && sug.amountBase === s.amountBase ? 'suggestion' : 'manual',
      }
    })

    if (hasCurrentInput || drafts.length === 0) {
      const built = buildCurrentDraft()
      if (!built) return
      drafts.push(built.draft)
    }

    setError(null)
    try {
      await save.mutateAsync({ month, drafts })
      close()
      toast.show({
        message:
          drafts.length === 1 ? 'Planned item added' : `${drafts.length} planned items added`,
      })
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function remove() {
    if (sheetState?.mode !== 'edit') return
    const item = sheetState.item
    close()
    await deleteItem.remove(item)
  }

  const stagedSummary = useMemo(() => {
    let expense = 0n
    let income = 0n
    for (const s of staged) {
      if (s.kind === 'income') income += s.amountBase
      else expense += s.amountBase
    }
    return {
      count: staged.length,
      expenseLabel: expense > 0n ? formatBdtWhole(expense) : null,
      incomeLabel: income > 0n ? `+${formatBdtWhole(income)}` : null,
    }
  }, [staged])

  const isEdit = sheetState?.mode === 'edit'

  return {
    open: sheetState !== null,
    isEdit,
    isRecurring: isEdit && sheetState.item.source === 'recurring',
    title: isEdit ? 'Edit planned item' : 'Log planned transaction',
    subtitle: formatMonthLabel(month),
    startAdd,
    startEdit,
    close,

    kind,
    setKind: (next: EntryKind) => {
      if (next === kind) return
      setKind(next)
      setCategoryId(null)
      setPickingCategory(true)
      setError(null)
    },

    categoryId,
    categoryName: category?.name ?? null,
    categoryIcon: category?.icon ?? 'circle-ellipsis',
    categoryColor: category?.color ?? '',
    pickingCategory,
    openCategoryPicker: () => setPickingCategory(true),
    pickGroups,
    expanded,
    pickCategory: (id: string) => {
      setCategoryId(id)
      setPickingCategory(false)
      setError(null)
    },

    amountLabel: formatTypedAmount(amount, BASE_CURRENCY),
    pressKey: (k: AmountKey) => setAmount((current) => applyAmountKey(current, k, SCALE)),
    note,
    setNote,

    suggestionLabel: suggestion
      ? `Suggested ${suggestion.amountLabel} · ${suggestion.basisLabel.toLowerCase()}`
      : null,
    applySuggestion: () => {
      if (suggestion) setAmount(toTypedAmount(suggestion.amountBase, SCALE))
    },
    overflowWarning,

    staged,
    stagedSummary,
    addAnother,
    removeStaged,

    error,
    submit: () => void submit(),
    isSaving: save.isPending,
    canRemove: isEdit,
    remove: () => void remove(),
  }
}

export type BudgetItemSheetModel = ReturnType<typeof useBudgetItemSheet>

// ---------------------------------------------------------------------------
// Category breakdown sheet (opened when tapping an expense or income tile)
// ---------------------------------------------------------------------------

export function useCategoryBreakdownSheet(
  expenseRows: readonly BudgetRowView[],
  incomeRows: readonly IncomeBudgetRowView[],
) {
  const [selected, setSelected] = useState<{ kind: EntryKind; categoryId: string } | null>(null)

  const expenseRow = useMemo(
    () =>
      selected?.kind === 'expense'
        ? (expenseRows.find((r) => r.key === selected.categoryId) ?? null)
        : null,
    [selected, expenseRows],
  )
  const incomeRow = useMemo(
    () =>
      selected?.kind === 'income'
        ? (incomeRows.find((r) => r.categoryId === selected.categoryId) ?? null)
        : null,
    [selected, incomeRows],
  )

  return {
    open: selected !== null && (expenseRow !== null || incomeRow !== null),
    kind: selected?.kind ?? null,
    expenseRow,
    incomeRow,
    openExpense: (categoryId: string) => setSelected({ kind: 'expense', categoryId }),
    openIncome: (categoryId: string) => setSelected({ kind: 'income', categoryId }),
    close: () => setSelected(null),
  }
}

export type CategoryBreakdownSheetModel = ReturnType<typeof useCategoryBreakdownSheet>
