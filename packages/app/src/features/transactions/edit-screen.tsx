import { isEntryKind, isTradeKind, isTransferKind } from '@spendy/core'
import { Screen, ScreenHeader, Text } from '@spendy/ui'
import { useEffect } from 'react'

import type { LedgerTransaction, Trade, Transfer } from '../../data/ledger'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock } from '../accounts/components'
import { useAccounts, useAssets } from '../accounts/hooks'
import { TradeForm, useTrade, useTradeEditor } from '../crypto'
import { TransferForm } from '../transfers/components'
import { useTransferEditor } from '../transfers/form-hooks'
import { useFeePresets, useTransfer } from '../transfers/hooks'
import { TransactionForm } from './components'
import { useTransactionEditor } from './form-hooks'
import { useGroupFee, useTransaction } from './hooks'

/**
 * Edit or delete an expense/income (F9, including any linked fee), a transfer (F16), or a crypto
 * conversion (F36), opened from any of its legs. Route /transactions/[id] on both apps.
 */
export function EditTransactionScreen() {
  const router = useAppRouter()
  const transaction = useTransaction(useRouteParam('id'))
  const data = transaction.data
  const loanFeeLoanId = data && data.kind === 'fee' && !data.deleted ? data.loanId : null
  const entryFeeGroupId = data && data.kind === 'expense' ? data.groupId : null
  const feeParentEntryId = data && data.kind === 'fee' && !data.loanId ? data.groupId : null
  const transferGroupId = data && !data.loanId && isTransferKind(data.kind) ? data.groupId : null
  const tradeGroupId =
    data && !data.loanId && (isTradeKind(data.kind) || data.kind === 'fee') ? data.groupId : null

  const entryFee = useGroupFee(entryFeeGroupId)
  const feeParentEntry = useTransaction(feeParentEntryId ?? undefined)
  const transfer = useTransfer(transferGroupId)
  const trade = useTrade(tradeGroupId)
  const presets = useFeePresets()
  const accounts = useAccounts()
  const assets = useAssets()
  const back = () => router.back(ROUTES.activity)

  useEffect(() => {
    if (loanFeeLoanId) router.replace(ROUTES.loan(loanFeeLoanId))
  }, [loanFeeLoanId, router])

  // The forms need the rows and their accounts'/assets' scales before setting initial values.
  if (data && !data.deleted && !loanFeeLoanId && accounts.data) {
    if (isEntryKind(data.kind) && (!entryFeeGroupId || !entryFee.isPending)) {
      return (
        <EditTransaction transaction={data} existingFee={entryFee.data ?? null} onBack={back} />
      )
    }
    if (
      feeParentEntry.data &&
      !feeParentEntry.data.deleted &&
      isEntryKind(feeParentEntry.data.kind)
    ) {
      return <EditTransaction transaction={feeParentEntry.data} existingFee={data} onBack={back} />
    }
    if (trade.data && !trade.data.out.deleted && assets.data) {
      return <EditTrade trade={trade.data} onBack={back} />
    }
    // Presets may fail to load; the fee then shows as a typed amount.
    if (transfer.data && !transfer.data.out.deleted && !presets.isPending) {
      return <EditTransfer transfer={transfer.data} onBack={back} />
    }
  }

  const pending =
    transaction.isPending ||
    accounts.isPending ||
    Boolean(loanFeeLoanId) ||
    (entryFeeGroupId !== null && entryFee.isPending) ||
    (feeParentEntryId !== null && feeParentEntry.isPending) ||
    (transferGroupId !== null && (transfer.isPending || presets.isPending)) ||
    (tradeGroupId !== null && (trade.isPending || assets.isPending))

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Transaction" onBack={back} />
      {pending ? (
        <LoadingBlock />
      ) : (
        <Text className="text-muted-foreground">
          {transaction.isError ||
          accounts.isError ||
          entryFee.isError ||
          feeParentEntry.isError ||
          transfer.isError ||
          trade.isError
            ? "Couldn't load this transaction."
            : data && !data.deleted && !transferGroupId && !tradeGroupId && !feeParentEntryId
              ? "This entry can't be edited here."
              : 'This transaction no longer exists.'}
        </Text>
      )}
    </Screen>
  )
}

function EditTransaction({
  transaction,
  existingFee,
  onBack,
}: {
  transaction: LedgerTransaction
  existingFee: LedgerTransaction | null
  onBack: () => void
}) {
  const editor = useTransactionEditor(transaction, { existingFee })
  return <TransactionForm title="Edit transaction" onBack={onBack} editor={editor} />
}

function EditTransfer({ transfer, onBack }: { transfer: Transfer; onBack: () => void }) {
  const editor = useTransferEditor(transfer)
  return <TransferForm title="Edit transfer" onBack={onBack} editor={editor} />
}

function EditTrade({ trade, onBack }: { trade: Trade; onBack: () => void }) {
  const editor = useTradeEditor(trade)
  return (
    <TradeForm
      title={editor.isStockMode ? 'Edit trade' : 'Edit conversion'}
      onBack={onBack}
      editor={editor}
    />
  )
}
