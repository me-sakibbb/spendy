import { TabBar } from '@spendy/ui'

import { useAppRouter, useCurrentPath } from '../lib/navigation'
import { ROUTES } from '../lib/routes'

const TABS = [
  { key: 'home', label: 'Home', icon: 'house', href: ROUTES.home },
  { key: 'activity', label: 'Activity', icon: 'receipt-text', href: ROUTES.activity },
  { key: 'budgets', label: 'Budgets', icon: 'chart-pie', href: ROUTES.budgets },
  { key: 'money', label: 'Money', icon: 'wallet', href: ROUTES.money },
] as const

/** Bottom tabs of the signed-in area, mounted by each app's tabs layout. */
export function AppTabBar() {
  const router = useAppRouter()
  const path = useCurrentPath()

  return (
    <TabBar
      items={TABS.map((tab) => {
        const active = tab.href === ROUTES.home ? path === tab.href : path.startsWith(tab.href)
        return {
          key: tab.key,
          label: tab.label,
          icon: tab.icon,
          active,
          onPress: () => {
            if (!active) router.replace(tab.href)
          },
        }
      })}
      centerAction={{
        label: 'Add transaction',
        icon: 'plus',
        onPress: () => router.push(ROUTES.add),
      }}
    />
  )
}
