import { Icon } from '@spendy/ui'
import { Pressable } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { TransactionForm } from '../transactions/components'
import { useTransactionEditor } from '../transactions/form-hooks'

/** Quick add, opened by the tab bar's + (F8, F11, F16). Route /add, outside the tabs. */
export function AddTransactionScreen() {
  const router = useAppRouter()
  const editor = useTransactionEditor(null)

  return (
    <TransactionForm
      title="New transaction"
      editor={editor}
      headerAction={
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
  )
}
