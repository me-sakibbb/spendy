import { currentMonth, formatMonthLabel, shiftMonth, type Month } from '@spendy/core'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

type SelectedMonth = {
  month: Month
  label: string
  prev: () => void
  next: () => void
  /** False on the current month; future months can't be opened. */
  canNext: boolean
}

const SelectedMonthContext = createContext<SelectedMonth | null>(null)

/** One month shared by Activity, Budgets and reports, so switching tabs keeps it. */
export function SelectedMonthProvider({ children }: { children: ReactNode }) {
  const [month, setMonth] = useState<Month>(() => currentMonth())
  const canNext = month < currentMonth()

  const value = useMemo<SelectedMonth>(
    () => ({
      month,
      label: formatMonthLabel(month),
      prev: () => setMonth((m) => shiftMonth(m, -1)),
      next: () => setMonth((m) => (m < currentMonth() ? shiftMonth(m, 1) : m)),
      canNext,
    }),
    [month, canNext],
  )

  return <SelectedMonthContext.Provider value={value}>{children}</SelectedMonthContext.Provider>
}

export function useSelectedMonth() {
  const value = useContext(SelectedMonthContext)
  if (!value) throw new Error('useSelectedMonth must be used inside <SpendyProvider>')
  return value
}
