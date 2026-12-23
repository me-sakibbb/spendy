import { Icon } from '@spendy/ui'
import { useState } from 'react'
import { Pressable } from 'react-native'

import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { TransactionForm } from '../transactions/components'
import { useTransactionEditor } from '../transactions/form-hooks'
import { TransferForm } from '../transfers/components'
import { useTransferEditor } from '../transfers/form-hooks'

/** Quick add, opened by the tab bar's + or Home's quick log (F8, F11, F16). Route /add, outside the tabs. */
export function AddTransactionScreen() {
  const router = useAppRouter()
  // Both forms stay mounted in state, so switching type keeps what was typed in each.
  // Home's quick log opens /add?category=<id> with that category picked.
  // Low-balance alerts open /add?mode=transfer&from=<id>&to=<id> pre-filled in Transfer mode.
  const categoryParam = useSearchParam('category')
  const modeParam = useSearchParam('mode')
  const fromParam = useSearchParam('from')
  const toParam = useSearchParam('to')
  const entry = useTransactionEditor(null, { categoryId: categoryParam })
  const transfer = useTransferEditor(null, {
    initialFromAccountId: fromParam,
    initialToAccountId: toParam,
  })
  const [isTransfer, setIsTransfer] = useState(modeParam === 'transfer')

  const close = (
    <Pressable
      role="button"
      aria-label="Close"
      hitSlop={8}
      onPress={() => router.back(ROUTES.home)}
      className="-mr-2 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
    >
      <Icon name="x" size={22} className="text-foreground" />
    </Pressable>
  )

  return isTransfer ? (
    <TransferForm
      title="New transaction"
      editor={transfer}
      headerAction={close}
      onEntryKind={(kind) => {
        entry.setKind(kind)
        setIsTransfer(false)
      }}
    />
  ) : (
    <TransactionForm
      title="New transaction"
      editor={entry}
      headerAction={close}
      onTransfer={() => setIsTransfer(true)}
    />
  )
}
