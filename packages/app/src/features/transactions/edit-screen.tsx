import { isEntryKind } from '@spendy/core'
import { Screen, ScreenHeader, Text } from '@spendy/ui'

import type { LedgerTransaction } from '../../data/ledger'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useAccounts } from '../accounts/hooks'
import { LoadingBlock } from '../accounts/components'
import { TransactionForm } from './components'
import { useTransactionEditor } from './form-hooks'
import { useTransaction } from './hooks'

/** Edit or delete an expense/income (F9). Route /transactions/[id] on both apps. */
export function EditTransactionScreen() {
  const router = useAppRouter()
  const transaction = useTransaction(useRouteParam('id'))
  const accounts = useAccounts()
  const back = () => router.back(ROUTES.activity)
  const data = transaction.data

  // The form needs the row and its account's scale before it can set its initial values.
  if (data && !data.deleted && isEntryKind(data.kind) && accounts.data) {
    return <EditTransaction transaction={data} onBack={back} />
  }

  const pending = transaction.isPending || accounts.isPending
  return (
    <Screen className="gap-6">
      <ScreenHeader title="Transaction" onBack={back} />
      {pending ? (
        <LoadingBlock />
      ) : (
        <Text className="text-muted-foreground">
          {transaction.isError || accounts.isError
            ? "Couldn't load this transaction."
            : data && !data.deleted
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
