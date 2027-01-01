import { initials } from '@spendy/core'
import { Avatar, MonthSwitcher, TopBar } from '@spendy/ui'
import type { ReactNode } from 'react'

import { useSelectedMonth } from '../features/month/hooks'
import { useProfile } from '../features/profile/hooks'
import { useAppRouter } from '../lib/navigation'
import { ROUTES } from '../lib/routes'

type AppTopBarProps = {
  title: string
  subtitle?: string
  /** Screen action shown before the avatar, e.g. Reorder. */
  action?: ReactNode
  /** Adds the shared month switcher under the title (Activity, Budgets, reports). */
  showMonth?: boolean
  /** Allows navigating past the current month in the month switcher (Budgets). */
  allowFutureMonth?: boolean
}

/** Top bar of every tab root: title, screen action and the avatar that opens Settings. */
export function AppTopBar({
  title,
  subtitle,
  action,
  showMonth,
  allowFutureMonth,
}: AppTopBarProps) {
  const router = useAppRouter()
  const name = useProfile().data?.display_name

  return (
    <TopBar
      title={title}
      subtitle={subtitle}
      trailing={
        <>
          {action}
          <Avatar
            initials={initials(name)}
            label="Settings"
            onPress={() => router.push(ROUTES.settings)}
          />
        </>
      }
    >
      {showMonth ? <AppMonthSwitcher allowFuture={allowFutureMonth} /> : null}
    </TopBar>
  )
}

/** The shared month switcher (useSelectedMonth), also used under stack screen headers. */
export function AppMonthSwitcher({ allowFuture }: { allowFuture?: boolean } = {}) {
  const { label, prev, next, canNext } = useSelectedMonth({ allowFuture })
  return <MonthSwitcher label={label} onPrev={prev} onNext={next} nextDisabled={!canNext} />
}
