import { Icon, Screen, ScreenHeader } from '@spendy/ui'
import { Pressable } from 'react-native'

import { PlaceholderNote } from '../../components/placeholder-note'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'

/** Quick add, opened by the tab bar's + (F8, F11, F16). Route /add, outside the tabs. */
export function AddTransactionScreen() {
  const router = useAppRouter()

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title="New transaction"
        action={
          <Pressable
            role="button"
            aria-label="Close"
            hitSlop={8}
            onPress={() => router.back(ROUTES.home)}
            className="-mr-2 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
          >
            <Icon name="x" size={22} className="text-foreground" />
          </Pressable>
        }
      />
      <PlaceholderNote title="Quick add" feature="F8" />
    </Screen>
  )
}
