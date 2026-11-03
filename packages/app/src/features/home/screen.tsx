import { formatDayLabel } from '@spendy/core'
import { Screen } from '@spendy/ui'

import { AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useProfile } from '../profile/hooks'
import { SafeToSpendCard } from './components'
import { useSafeToSpend } from './hooks'

/** Home tab. Route / on both apps. Answers "what can I still spend today?" (F19). */
export function HomeScreen() {
  const router = useAppRouter()
  const name = useProfile().data?.display_name
  const safe = useSafeToSpend()

  return (
    <Screen className="gap-6">
      <AppTopBar title={name ? `Hi, ${name}` : 'Spendy'} subtitle={formatDayLabel()} />
      <SafeToSpendCard
        view={safe.data}
        isError={safe.isError}
        onRetry={safe.refetch}
        onSetBudget={() => router.push(ROUTES.budgets)}
      />
    </Screen>
  )
}
