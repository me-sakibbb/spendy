import {
  applyAmountKey,
  budgetLimit,
  childBudgetOverflow,
  FIAT_CURRENCIES,
  formatMonthLabel,
  formatTypedAmount,
  parseAmount,
  toTypedAmount,
  uuidv7,
  BASE_CURRENCY,
  type AmountKey,
  type BudgetKey,
  type Month,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import type { Budget } from '../../data/ledger'
import { useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useCategories, useExpandedCategories, type CategoryGroup } from '../categories/hooks'
import { useToast } from '../toast/toast'
import {
  formatBdt,
  formatSignedBdt,
  useBudgets,
  useDeleteBudget,
  useSaveBudgets,
  type SuggestionView,
} from './hooks'

const SCALE = FIAT_CURRENCIES.BDT.scale

/** What the sheet is doing: picking a category for a new budget, or setting one key's amount. */
type SheetTarget = { mode: 'pick' } | { mode: 'amount'; key: BudgetKey }

/**
 * The budget sheet (F18): pick a category (new budget) and type the amount on the keypad, with
 * the suggestion (F22), carried-over amount (F21) and the subcategory warning (4.5).
 */
export function useBudgetSheet(month: Month, suggestions: readonly SuggestionView[]) {
  const { randomBytes } = useServices()
  const toast = useToast()
  const categories = useCategories()
  const budgets = useBudgets(month)
  const save = useSaveBudgets()
  const deleteBudget = useDeleteBudget()
  const expanded = useExpandedCategories()
  const [target, setTarget] = useState<SheetTarget | null>(null)
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)

  const byKey = useMemo(
    () => new Map((budgets.data ?? []).map((b) => [b.categoryId ?? 'overall', b])),
    [budgets.data],
  )
  const key = target?.mode === 'amount' ? target.key : undefined
  const existing = key === undefined ? undefined : byKey.get(key ?? 'overall')
  const category = key ? categories.data?.byId.get(key) : undefined
  const suggestion = key === undefined ? undefined : suggestions.find((s) => s.categoryId === key)

  const openAmount = (next: BudgetKey, typed?: string) => {
    const current = byKey.get(next ?? 'overall')
    setTarget({ mode: 'amount', key: next })
    setAmount(typed ?? (current ? toTypedAmount(current.amountBase, SCALE) : ''))
    setError(null)
  }

  /** Live categories without a budget this month, grouped by parent, for picking. */
  const pickGroups = useMemo((): CategoryGroup[] => {
    const groups = categories.data?.groups.expense ?? []
    return groups
      .map((g) => ({
        parent: g.parent,
        children: g.children.filter((c) => !byKey.has(c.id)),
      }))
      .filter((g) => !byKey.has(g.parent.id) || g.children.length > 0)
  }, [categories.data, byKey])

  const amountBase = parseAmount(amount || '0', SCALE) ?? 0n

  /** Subcategory budgets would add up to more than their parent's (warned, not blocked). */
  const overflowWarning = useMemo(() => {
    if (!key || !categories.data) return null
    const all = budgets.data ?? []
    const limitWith = (b: Budget) =>
      b.categoryId === key ? amountBase + b.rolloverBase : budgetLimit(b)
    const typedLimit = amountBase + (existing?.rolloverBase ?? 0n)
    const parentId = category?.parentId ?? null
    const parentKey = parentId ?? key
    const parentBudget = byKey.get(parentKey)
    const childIds = new Set(
      categories.data.all.filter((c) => c.parentId === parentKey).map((c) => c.id),
    )
    const childLimits = all.filter((b) => b.categoryId && childIds.has(b.categoryId)).map(limitWith)
    if (parentId && !existing) childLimits.push(typedLimit)
    const parentLimit = parentId ? (parentBudget ? budgetLimit(parentBudget) : null) : typedLimit
    if (parentLimit === null) return null
    const overflow = childBudgetOverflow(parentLimit, childLimits)
    if (overflow === 0n) return null
    const parentName = parentId
      ? (categories.data.byId.get(parentId)?.name ?? 'the parent')
      : 'this'
    return `Subcategory budgets add up to ${formatBdt(overflow)} more than ${parentName} budget.`
  }, [key, categories.data, budgets.data, amountBase, existing, category, byKey])

  const close = () => {
    setTarget(null)
    setError(null)
  }

  async function submit() {
    if (key === undefined) return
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
            categoryId: key,
            amountBase: parsed,
            source: suggestion && suggestion.amountBase === parsed ? 'suggestion' : 'manual',
          },
        ],
      })
      close()
      toast.show({ message: existing ? 'Budget updated' : 'Budget set' })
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
    open: target !== null,
    mode: target?.mode ?? null,
    title:
      target?.mode === 'pick'
        ? 'Add a budget'
        : key === null
          ? 'Overall budget'
          : `${category?.name ?? 'Category'} budget`,
    subtitle: formatMonthLabel(month),
    /** Opens the sheet for a new category budget. */
    startAdd: () => {
      setTarget({ mode: 'pick' })
      setError(null)
    },
    /** Opens the sheet on one key; `typed` pre-fills the amount, e.g. an edited suggestion. */
    startEdit: (next: BudgetKey, typedAmount?: bigint) =>
      openAmount(next, typedAmount === undefined ? undefined : toTypedAmount(typedAmount, SCALE)),
    close,

    pickGroups,
    expanded,
    pick: (id: string) => openAmount(id),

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
    overflowWarning,
    error,
    submit: () => void submit(),
    isSaving: save.isPending,
    canRemove: Boolean(existing),
    remove: () => void remove(),
  }
}

export type BudgetSheetModel = ReturnType<typeof useBudgetSheet>
