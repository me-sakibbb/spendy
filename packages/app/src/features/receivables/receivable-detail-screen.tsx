import { Button, cn, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useState } from 'react'
import { View } from 'react-native'

import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { useAccounts as useAccountsHook } from '../accounts/hooks'
import {
  ReceivableDueBadge,
  RecordDisbursementSheet,
  RecordReceiptSheet,
} from './components'
import {
  useDeleteDisbursement,
  useDeleteReceipt,
  useDeleteReceivable,
  useReceivables,
  useSettleVariance,
} from './hooks'

/** Receivable lifecycle detail screen (F53, F54). Route /receivables/[id]. */
export function ReceivableDetailScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const haptics = useHaptics()
  const receivables = useReceivables()
  const accounts = useAccountsHook()
  const deleteRec = useDeleteReceivable()
  const deleteReceipt = useDeleteReceipt()
  const deleteDisb = useDeleteDisbursement()
  const settleVariance = useSettleVariance()

  const [receiptOpen, setReceiptOpen] = useState(false)
  const [disburseOpen, setDisburseOpen] = useState(false)
  const [disburseItemId, setDisburseItemId] = useState<string | null>(null)

  const item = id ? (receivables.data?.byId.get(id) ?? null) : null
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archived && a.asset === item?.asset)

  async function handleDelete() {
    if (!item) return
    await deleteRec.remove(item.id)
    router.back(ROUTES.receivables)
  }

  async function handleSettleVariance() {
    if (!item) return
    const acct = item.receipts[0]?.accountId ?? activeAccounts[0]?.id
    if (!acct) return
    await settleVariance.settle({ receivableId: item.id, accountId: acct })
  }

  return (
    <Screen className="gap-5">
      <ScreenHeader
        title="Receivable"
        onBack={() => router.back(ROUTES.receivables)}
        action={
          item ? (
            <View className="flex-row gap-2">
              {!item.isDirectIncome ? (
                <IconButton
                  icon="pencil"
                  label="Edit receivable"
                  onPress={() => router.push(ROUTES.receivableEdit(item.id))}
                />
              ) : null}
              <IconButton
                icon="trash"
                label="Delete receivable"
                disabled={deleteRec.isPending}
                onPress={() => void handleDelete()}
              />
            </View>
          ) : null
        }
      />

      {receivables.isPending ? (
        <LoadingBlock />
      ) : receivables.isError || !item ? (
        <RetryBlock
          message="Couldn't load this receivable."
          onRetry={() => void receivables.refetch()}
        />
      ) : (
        <>
          {/* Hero summary */}
          <View className="bg-hero gap-3 rounded-xl p-5">
            <View className="flex-row items-start justify-between gap-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-hero-muted text-xs">{item.payerLabel}</Text>
                <Text className="text-lg font-semibold text-white" numberOfLines={2}>
                  {item.title}
                </Text>
              </View>
              <ReceivableDueBadge state={item.dueState} label={item.dueLabel} />
            </View>

            <View className="flex-row items-baseline justify-between pt-1">
              <View>
                <Text className="text-hero-muted text-xs">Expected gross</Text>
                <Text className="text-3xl font-bold tabular-nums text-white">
                  {item.expectedLabel}
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-hero-muted text-xs">Your net income</Text>
                <Text className="text-primary text-xl font-bold tabular-nums">
                  {item.receivedIncomeLabel}
                </Text>
              </View>
            </View>

            <View className="flex-row flex-wrap gap-4 border-t border-white/10 pt-3">
              <View>
                <Text className="text-hero-muted text-[11px]">Received</Text>
                <Text className="text-sm font-semibold tabular-nums text-white">
                  {item.receivedGrossLabel}
                </Text>
              </View>
              {item.plannedDisbursement > 0n || item.disbursedTotal > 0n ? (
                <>
                  <View>
                    <Text className="text-hero-muted text-[11px]">Disbursed</Text>
                    <Text className="text-sm font-semibold tabular-nums text-white">
                      {item.disbursedTotalLabel}
                    </Text>
                  </View>
                  <View>
                    <Text className="text-hero-muted text-[11px]">
                      {item.netDisbursementBalance < 0n ? 'Pre-disbursed' : 'To disburse'}
                    </Text>
                    <Text
                      className={cn(
                        'text-sm font-semibold tabular-nums',
                        item.netDisbursementBalance > 0n
                          ? 'text-expense'
                          : item.netDisbursementBalance < 0n
                            ? 'text-primary'
                            : 'text-white',
                      )}
                    >
                      {item.netDisbursementLabel}
                    </Text>
                  </View>
                </>
              ) : null}
            </View>
          </View>

          {/* Primary actions */}
          <View className="flex-row gap-3">
            {item.remainingToReceive > 0n ? (
              <Button
                className="flex-1 gap-1.5"
                onPress={() => {
                  haptics.tap()
                  setReceiptOpen(true)
                }}
              >
                <Icon name="arrow-down-left" size={18} className="text-primary-foreground" />
                <Text>Record receipt</Text>
              </Button>
            ) : null}
            {item.plannedDisbursement > 0n || item.heldTotal > 0n ? (
              <Button
                variant={item.remainingToReceive > 0n ? 'secondary' : 'default'}
                className="flex-1 gap-1.5"
                onPress={() => {
                  haptics.tap()
                  setDisburseItemId(null)
                  setDisburseOpen(true)
                }}
              >
                <Icon
                  name="arrow-up-right"
                  size={18}
                  className={
                    item.remainingToReceive > 0n ? 'text-foreground' : 'text-primary-foreground'
                  }
                />
                <Text>{item.receivedGross === 0n ? 'Pre-disburse' : 'Disburse'}</Text>
              </Button>
            ) : null}
          </View>

          {/* Variance settlement banner */}
          {item.remainingToReceive === 0n && item.hasVariance ? (
            <View className="bg-card border-border gap-3 rounded-xl border p-4">
              <View className="gap-1">
                <Text className="text-sm font-semibold">
                  {item.netDisbursementBalance > 0n
                    ? `Unspent disbursement: ${item.netDisbursementLabel}`
                    : `Over-disbursed by ${item.netDisbursementLabel}`}
                </Text>
                <Text className="text-muted-foreground text-xs">
                  {item.netDisbursementBalance > 0n
                    ? 'Done paying everyone? Settle this into your net income.'
                    : 'You paid more than was held. Settle to adjust your net income automatically.'}
                </Text>
              </View>
              <Button
                variant="secondary"
                size="sm"
                loading={settleVariance.isPending}
                onPress={() => void handleSettleVariance()}
              >
                <Text>Settle variance &amp; mark complete</Text>
              </Button>
            </View>
          ) : null}

          {/* Planned recipients */}
          {item.itemViews.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-base font-semibold">Disbursement plan</Text>
              {item.itemViews.map((sub) => (
                <ListRow
                  key={sub.id}
                  title={sub.recipientName}
                  subtitle={
                    sub.paid
                      ? `Paid ${sub.paidLabel}`
                      : `Paid ${sub.paidLabel} · ${sub.remainingLabel} left`
                  }
                  leading={
                    <View
                      className={cn(
                        'h-10 w-10 items-center justify-center rounded-md',
                        sub.paid ? 'bg-primary/15' : 'bg-secondary',
                      )}
                    >
                      <Icon
                        name={sub.paid ? 'check-circle-2' : 'clock'}
                        size={18}
                        className={sub.paid ? 'text-link' : 'text-muted-foreground'}
                      />
                    </View>
                  }
                  trailing={
                    !sub.paid ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          haptics.tap()
                          setDisburseItemId(sub.id)
                          setDisburseOpen(true)
                        }}
                      >
                        <Text>{item.receivedGross === 0n ? 'Pre-pay' : 'Pay'}</Text>
                      </Button>
                    ) : (
                      <Text className="text-link text-sm font-semibold tabular-nums">
                        {sub.plannedLabel}
                      </Text>
                    )
                  }
                />
              ))}
            </View>
          ) : null}

          {/* Receipt history */}
          {item.receiptViews.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-base font-semibold">Receipts</Text>
              {item.receiptViews.map((r) => (
                <ListRow
                  key={r.groupId}
                  title={r.grossLabel}
                  subtitle={`${r.accountName} · ${r.dateLabel} · Net ${r.incomeLabel}${r.holdAmount > 0n ? ` · Hold ${r.holdLabel}` : ''}`}
                  leading={
                    <View className="bg-primary/15 h-10 w-10 items-center justify-center rounded-md">
                      <Icon name="arrow-down-left" size={18} className="text-income" />
                    </View>
                  }
                  trailing={
                    <IconButton
                      icon="trash"
                      label="Delete receipt"
                      disabled={deleteReceipt.isPending}
                      onPress={() => void deleteReceipt.remove(r.groupId)}
                    />
                  }
                />
              ))}
            </View>
          ) : null}

          {/* Disbursement payout history */}
          {item.disbursementViews.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-base font-semibold">Disbursements paid</Text>
              {item.disbursementViews.map((d) => (
                <ListRow
                  key={d.id}
                  title={d.recipientName}
                  subtitle={`${d.accountName} · ${d.dateLabel}${d.feeLabel ? ` · Fee ${d.feeLabel}` : ''}`}
                  leading={
                    <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
                      <Icon name="arrow-up-right" size={18} className="text-expense" />
                    </View>
                  }
                  trailing={
                    <View className="flex-row items-center gap-2">
                      <Text className="text-expense font-semibold tabular-nums">
                        −{d.amountLabel}
                      </Text>
                      <IconButton
                        icon="trash"
                        label="Delete payout"
                        disabled={deleteDisb.isPending}
                        onPress={() => void deleteDisb.remove(d.id)}
                      />
                    </View>
                  }
                />
              ))}
            </View>
          ) : null}

          <RecordReceiptSheet
            open={receiptOpen}
            receivable={item}
            accounts={accounts.data ?? []}
            onClose={() => setReceiptOpen(false)}
          />

          <RecordDisbursementSheet
            open={disburseOpen}
            receivable={item}
            preselectedItemId={disburseItemId}
            accounts={accounts.data ?? []}
            onClose={() => setDisburseOpen(false)}
          />
        </>
      )}
    </Screen>
  )
}
