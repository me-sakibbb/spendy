import { Screen } from '@spendy/ui'

import { AppTopBar } from '../../components/app-top-bar'
import { PlaceholderNote } from '../../components/placeholder-note'

/** Budgets tab (F18-F22, budget vs actual F25). Route /budgets on both apps. */
export function BudgetsScreen() {
  return (
    <Screen className="gap-6">
      <AppTopBar title="Budgets" showMonth />
      <PlaceholderNote title="Monthly budgets" feature="F18" />
    </Screen>
  )
}
