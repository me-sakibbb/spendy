import { Screen } from '@spendy/ui'

import { AppTopBar } from '../../components/app-top-bar'
import { PlaceholderNote } from '../../components/placeholder-note'

/** Activity tab: the month's transactions (F9). Route /activity on both apps. */
export function ActivityScreen() {
  return (
    <Screen className="gap-6">
      <AppTopBar title="Activity" showMonth />
      <PlaceholderNote title="Transactions" feature="F8 and F9" />
    </Screen>
  )
}
