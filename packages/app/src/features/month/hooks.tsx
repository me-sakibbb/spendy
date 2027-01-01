import {
  currentMonth,
  dayKey,
  daysLeftInMonth,
  formatMonthLabel,
  msUntilNextDay,
  shiftMonth,
  type DayKey,
  type Month,
} from '@spendy/core'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'

type SelectedMonth = {
  month: Month
  label: string
  prev: () => void
  next: () => void
  /** False on the current month unless `allowFuture` is enabled. */
  canNext: boolean
}

type SelectedMonthState = {
  month: Month
  setMonth: Dispatch<SetStateAction<Month>>
}

const SelectedMonthContext = createContext<SelectedMonthState | null>(null)

/** One month shared by Activity, Budgets and reports, so switching tabs keeps it. */
export function SelectedMonthProvider({ children }: { children: ReactNode }) {
  const [month, setMonth] = useState<Month>(() => currentMonth())

  const value = useMemo<SelectedMonthState>(() => ({ month, setMonth }), [month])

  return <SelectedMonthContext.Provider value={value}>{children}</SelectedMonthContext.Provider>
}

export function useSelectedMonth(options?: { allowFuture?: boolean }): SelectedMonth {
  const value = useContext(SelectedMonthContext)
  if (!value) throw new Error('useSelectedMonth must be used inside <SpendyProvider>')

  const allowFuture = Boolean(options?.allowFuture)
  const { month: rawMonth, setMonth } = value

  return useMemo<SelectedMonth>(() => {
    if (allowFuture) {
      return {
        month: rawMonth,
        label: formatMonthLabel(rawMonth),
        prev: () => setMonth((m) => shiftMonth(m, -1)),
        next: () => setMonth((m) => shiftMonth(m, 1)),
        canNext: true,
      }
    }

    const now = currentMonth()
    const effective = rawMonth > now ? now : rawMonth
    return {
      month: effective,
      label: formatMonthLabel(effective),
      prev: () =>
        setMonth((m) => {
          const cur = currentMonth()
          return shiftMonth(m > cur ? cur : m, -1)
        }),
      next: () =>
        setMonth((m) => {
          const cur = currentMonth()
          return m < cur ? shiftMonth(m, 1) : cur
        }),
      canNext: effective < now,
    }
  }, [rawMonth, setMonth, allowFuture])
}

export type Today = {
  day: DayKey
  month: Month
  /** Days left in the month, today included. */
  daysLeft: number
}

function readToday(): Today {
  const now = new Date()
  return { day: dayKey(now), month: currentMonth(now), daysLeft: daysLeftInMonth(now) }
}

/** Today in Dhaka; re-renders at midnight so day-based numbers (safe-to-spend) recalculate. */
export function useToday(): Today {
  const [today, setToday] = useState(readToday)

  useEffect(() => {
    // +1s so the timer never fires a hair before midnight and reads the old day.
    const timer = setTimeout(() => setToday(readToday()), msUntilNextDay() + 1000)
    return () => clearTimeout(timer)
  }, [today.day])

  return today
}
