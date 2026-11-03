import { isEntryKind, isTransferKind } from '@spendy/core'
import { Screen, ScreenHeader, Text } from '@spendy/ui'

import type { LedgerTransaction, Transfer } from '../../data/ledger'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useAccounts } from '../accounts/hooks'
import { LoadingBlock } from '../accounts/components'
import { TransferForm } from '../transfers/components'
import { useTransferEditor } from '../transfers/form-hooks'
import { useFeePresets, useTransfer } from '../transfers/hooks'
import { TransactionForm } from './components'
import { useTransactionEditor } from './form-hooks'
import { useTransaction } from './hooks'

/**
 * Edit or delete an expense/income (F9) or a whole transfer (F16), opened from any of its legs.
 * Route /transactions/[id] on both apps.
 */
export function EditTransactionScreen() {
  const router = useAppRouter()
  const transaction = useTransaction(useRouteParam('id'))
  const data = transaction.data
  const groupId = data && isTransferKind(data.kind) ? data.groupId : null
  const transfer = useTransfer(groupId)
  const presets = useFeePresets()
  const accounts = useAccounts()
  const back = () => router.back(ROUTES.activity)

  // The forms need the rows and their accounts' scales before they can set initial values.
  if (data && !data.deleted && accounts.data) {
    if (isEntryKind(data.kind)) {
      return <EditTransaction transaction={data} onBack={back} />
    }
    // Presets may fail to load; the fee then shows as a typed amount.
    if (transfer.data && !transfer.data.out.deleted && !presets.isPending) {
      return <EditTransfer transfer={transfer.data} onBack={back} />
    }
  }

  const pending =
    transaction.isPending ||
    accounts.isPending ||
    (groupId !== null && (transfer.isPending || presets.isPending))
  return (
    <Screen className="gap-6">
      <ScreenHeader title="Transaction" onBack={back} />
      {pending ? (
        <LoadingBlock />
      ) : (
        <Text className="text-muted-foreground">
          {transaction.isError || accounts.isError || transfer.isError
            ? "Couldn't load this transaction."
            : data && !data.deleted && !groupId
              ? "This entry can't be edited here."
              : 'This transaction no longer exists.'}
        </Text>
      )}
    </Screen>
  )
}

function EditTransaction({
  transaction,
  onBack,
}: {
  transaction: LedgerTransaction
  onBack: () => void
}) {
  const editor = useTransactionEditor(transaction)
  return <TransactionForm title="Edit transaction" onBack={onBack} editor={editor} />
}

function EditTransfer({ transfer, onBack }: { transfer: Transfer; onBack: () => void }) {
  const editor = useTransferEditor(transfer)
  return <TransferForm title="Edit transfer" onBack={onBack} editor={editor} />
}
