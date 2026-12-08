import { Button, cn, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { useAccounts as useAccountsHook } from '../accounts/hooks'
import { ReceivableDueBadge, RecordDisbursementSheet, RecordReceiptSheet } from './components'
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
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({})

  function toggleItem(itemId: string) {
    haptics.tap()
    setExpandedItems((prev) => ({ ...prev, [itemId]: !prev[itemId] }))
  }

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
                <Text className="text-hero-muted text-xs">Your net income</Text>
                <Text
                  className={cn(
                    'text-3xl font-bold tabular-nums',
                    item.effectiveNetIncome < 0n ? 'text-expense' : 'text-primary',
                  )}
                >
                  {item.effectiveNetIncomeLabel}
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-hero-muted text-xs">Expected gross</Text>
                <Text className="text-xl font-bold tabular-nums text-white">
                  {item.expectedLabel}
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
                      {item.netDisbursementBalance > 0n
                        ? 'To disburse'
                        : item.overDisbursedAmount > 0n
                          ? 'Over-disbursed'
                          : item.preDisbursedAdvance > 0n
                            ? 'Pre-disbursed'
                            : 'To disburse'}
                    </Text>
                    <Text
                      className={cn(
                        'text-sm font-semibold tabular-nums',
                        item.netDisbursementBalance > 0n || item.overDisbursedAmount > 0n
                          ? 'text-expense'
                          : item.preDisbursedAdvance > 0n
                            ? 'text-primary'
                            : 'text-white',
                      )}
                    >
                      {item.netDisbursementBalance > 0n
                        ? item.netDisbursementLabel
                        : item.overDisbursedAmount > 0n
                          ? item.overDisbursedLabel
                          : item.preDisbursedAdvance > 0n
                            ? item.preDisbursedLabel
                            : item.netDisbursementLabel}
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
            {item.remainingToDisburse > 0n || item.netDisbursementBalance > 0n ? (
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

          {/* Disbursements (planned + payouts unified) */}
          {item.itemViews.length > 0 || item.unlinkedDisbursementViews.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-base font-semibold">Disbursements</Text>
              {item.itemViews.map((sub) => {
                if (sub.paid && sub.payouts.length === 1) {
                  const p = sub.payouts[0]!
                  return (
                    <ListRow
                      key={sub.id}
                      title={sub.recipientName}
                      subtitle={`${p.accountName} · ${p.dateLabel}${p.feeLabel ? ` · Fee ${p.feeLabel}` : ''}`}
                      leading={
                        <View className="bg-primary/15 h-10 w-10 items-center justify-center rounded-md">
                          <Icon name="check-circle-2" size={18} className="text-link" />
                        </View>
                      }
                      trailing={
                        <View className="flex-row items-center gap-2">
                          <Text className="text-link text-sm font-semibold tabular-nums">
                            {p.amountLabel}
                          </Text>
                          <IconButton
                            icon="trash"
                            label="Delete payout"
                            disabled={deleteDisb.isPending}
                            onPress={() => void deleteDisb.remove(p.id)}
                          />
                        </View>
                      }
                    />
                  )
                }

                if (sub.payouts.length === 0) {
                  return (
                    <ListRow
                      key={sub.id}
                      title={sub.recipientName}
                      subtitle={`Planned ${sub.plannedLabel}`}
                      leading={
                        <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
                          <Icon name="clock" size={18} className="text-muted-foreground" />
                        </View>
                      }
                      trailing={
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
                      }
                    />
                  )
                }

                const isExpanded = Boolean(expandedItems[sub.id])
                const subtitleBase = sub.paid
                  ? `Paid ${sub.paidLabel}`
                  : `Paid ${sub.paidLabel} · ${sub.remainingLabel} left`
                const subtitle =
                  sub.payouts.length > 1
                    ? `${subtitleBase} · ${sub.payouts.length} steps`
                    : subtitleBase

                return (
                  <View
                    key={sub.id}
                    className="bg-card border-border overflow-hidden rounded-xl border"
                  >
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Pressable
                        onPress={() => toggleItem(sub.id)}
                        className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-70"
                      >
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
                        <View className="min-w-0 flex-1 gap-0.5">
                          <Text className="text-base font-medium" numberOfLines={1}>
                            {sub.recipientName}
                          </Text>
                          <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                            {subtitle}
                          </Text>
                        </View>
                      </Pressable>
                      {!sub.paid ? (
                        <View className="flex-row items-center gap-2">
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
                          <Pressable
                            onPress={() => toggleItem(sub.id)}
                            hitSlop={8}
                            aria-label={isExpanded ? 'Collapse steps' : 'Expand steps'}
                            className="p-1 active:opacity-70"
                          >
                            <Icon
                              name={isExpanded ? 'chevron-up' : 'chevron-down'}
                              size={16}
                              className="text-muted-foreground"
                            />
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => toggleItem(sub.id)}
                          hitSlop={8}
                          className="flex-row items-center gap-1.5 active:opacity-70"
                        >
                          <Text className="text-link text-sm font-semibold tabular-nums">
                            {sub.paidLabel}
                          </Text>
                          <Icon
                            name={isExpanded ? 'chevron-up' : 'chevron-down'}
                            size={16}
                            className="text-muted-foreground"
                          />
                        </Pressable>
                      )}
                    </View>
                    {isExpanded ? (
                      <View className="border-border border-t">
                        {sub.payouts.map((p, idx) => (
                          <View
                            key={p.id}
                            className={cn(
                              'flex-row items-center justify-between gap-2 px-4 py-2.5',
                              idx > 0 && 'border-border border-t',
                            )}
                          >
                            <Text
                              className="text-muted-foreground flex-1 text-xs"
                              numberOfLines={1}
                            >
                              {`${p.accountName} · ${p.dateLabel}${p.feeLabel ? ` · Fee ${p.feeLabel}` : ''}`}
                            </Text>
                            <View className="flex-row items-center gap-2">
                              <Text className="text-foreground text-xs font-semibold tabular-nums">
                                {p.amountLabel}
                              </Text>
                              <IconButton
                                icon="trash"
                                label="Delete payout"
                                disabled={deleteDisb.isPending}
                                onPress={() => void deleteDisb.remove(p.id)}
                              />
                            </View>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                )
              })}

              {item.unlinkedDisbursementViews.map((d) => (
                <ListRow
                  key={d.id}
                  title={d.recipientName}
                  subtitle={`${d.accountName} · ${d.dateLabel}${d.feeLabel ? ` · Fee ${d.feeLabel}` : ''}`}
                  leading={
                    <View className="bg-primary/15 h-10 w-10 items-center justify-center rounded-md">
                      <Icon name="check-circle-2" size={18} className="text-link" />
                    </View>
                  }
                  trailing={
                    <View className="flex-row items-center gap-2">
                      <Text className="text-link text-sm font-semibold tabular-nums">
                        {d.amountLabel}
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
