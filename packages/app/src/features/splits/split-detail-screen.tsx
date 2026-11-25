import { initials } from '@spendy/core'
import { Avatar, Button, cn, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useState } from 'react'
import { View } from 'react-native'

import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { RepaymentSheet } from '../loans/components'
import { useLoans, type LoanView } from '../loans/hooks'
import { useDeleteSplitExpense, useSplitExpense } from './hooks'

/** Split Bill detail screen (F55). Route /splits/[id] on both apps. */
export function SplitDetailScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const haptics = useHaptics()
  const split = useSplitExpense(id)
  const loans = useLoans()
  const deleteSplit = useDeleteSplitExpense()

  const [repayLoan, setRepayLoan] = useState<LoanView | null>(null)

  async function handleDelete() {
    if (!split.data) return
    await deleteSplit.remove(split.data.id)
    router.back(ROUTES.activity)
  }

  return (
    <Screen className="gap-5">
      <ScreenHeader
        title="Split bill"
        onBack={() => router.back(ROUTES.activity)}
        action={
          split.data ? (
            <IconButton
              icon="trash"
              label="Delete split bill"
              disabled={deleteSplit.isPending}
              onPress={() => void handleDelete()}
            />
          ) : null
        }
      />

      {split.isPending ? (
        <LoadingBlock />
      ) : split.isError || !split.data ? (
        <RetryBlock
          message="Couldn't load this split bill."
          onRetry={() => void split.refetch()}
        />
      ) : (
        <>
          <View className="bg-hero gap-3 rounded-xl p-5">
            <Text className="text-hero-muted text-xs">
              {split.data.categoryName} · {split.data.occurredLabel} · {split.data.accountName}
            </Text>
            <Text className="text-lg font-semibold text-white">{split.data.note}</Text>

            <View className="flex-row items-baseline justify-between pt-1">
              <View>
                <Text className="text-hero-muted text-xs">Total paid</Text>
                <Text className="text-3xl font-bold tabular-nums text-white">
                  {split.data.totalLabel}
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-hero-muted text-xs">Your expense</Text>
                <Text className="text-expense text-xl font-bold tabular-nums">
                  {split.data.myShareLabel}
                </Text>
              </View>
            </View>

            <View className="flex-row gap-5 border-t border-white/10 pt-3">
              <View>
                <Text className="text-hero-muted text-[11px]">Friends’ share</Text>
                <Text className="text-sm font-semibold tabular-nums text-white">
                  {split.data.friendsTotalLabel}
                </Text>
              </View>
              <View>
                <Text className="text-hero-muted text-[11px]">Collected</Text>
                <Text className="text-primary text-sm font-semibold tabular-nums">
                  {split.data.collectedLabel}
                </Text>
              </View>
              <View>
                <Text className="text-hero-muted text-[11px]">Remaining</Text>
                <Text className="text-sm font-semibold tabular-nums text-white">
                  {split.data.remainingLabel}
                </Text>
              </View>
            </View>
          </View>

          <View className="gap-2.5">
            <Text className="text-base font-semibold">
              Split with ({split.data.participantLoans.length})
            </Text>
            {split.data.participantLoans.map((p) => {
              const settled = p.status === 'settled'
              const fullLoan = loans.data?.byId.get(p.id) ?? null
              return (
                <ListRow
                  key={p.id}
                  title={p.contactName}
                  subtitle={
                    settled
                      ? `Settled · Paid ${p.repaidLabel}`
                      : `Owes ${p.remainingLabel} of ${p.principalLabel}`
                  }
                  leading={<Avatar initials={initials(p.contactName)} />}
                  onPress={() => router.push(ROUTES.loan(p.id))}
                  trailing={
                    !settled && fullLoan ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          haptics.tap()
                          setRepayLoan(fullLoan)
                        }}
                      >
                        <Text>Payback</Text>
                      </Button>
                    ) : (
                      <View className="flex-row items-center gap-1">
                        <Icon name="check-circle-2" size={16} className="text-link" />
                        <Text className={cn('text-link text-sm font-semibold')}>Paid</Text>
                      </View>
                    )
                  }
                />
              )
            })}
          </View>

          {repayLoan ? (
            <RepaymentSheet
              open={Boolean(repayLoan)}
              loan={repayLoan}
              onClose={() => setRepayLoan(null)}
            />
          ) : null}
        </>
      )}
    </Screen>
  )
}
