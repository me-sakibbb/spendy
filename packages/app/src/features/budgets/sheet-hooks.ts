import {
  applyAmountKey,
  BASE_CURRENCY,
  FIAT_CURRENCIES,
  formatMonthLabel,
  formatTypedAmount,
  parseAmount,
  toTypedAmount,
  uuidv7,
  type AmountKey,
  type Month,
} from '@spendy/core'
import { useMemo, useState } from 'react'

import { useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useToast } from '../toast/toast'
import {
  formatSignedBdt,
  useBudgets,
  useDeleteBudget,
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
// Category breakdown sheet (opened when tapping an expense or income tile)
// ---------------------------------------------------------------------------

export function useCategoryBreakdownSheet(
  expenseRows: readonly BudgetRowView[],
  incomeRows: readonly IncomeBudgetRowView[],
) {
  const [selected, setSelected] = useState<
    { kind: 'expense'; rowId: string } | { kind: 'income'; categoryId: string } | null
  >(null)

  const expenseRow = useMemo(() => {
    if (selected?.kind !== 'expense') return null
    for (const row of expenseRows) {
      if (row.id === selected.rowId) return row
      const child = row.children.find((c) => c.id === selected.rowId)
      if (child) return child
    }
    return null
  }, [selected, expenseRows])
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
    openExpense: (rowId: string) => setSelected({ kind: 'expense', rowId }),
    openIncome: (categoryId: string) => setSelected({ kind: 'income', categoryId }),
    close: () => setSelected(null),
  }
}

export type CategoryBreakdownSheetModel = ReturnType<typeof useCategoryBreakdownSheet>
