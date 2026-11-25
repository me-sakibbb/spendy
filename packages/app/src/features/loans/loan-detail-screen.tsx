import { Button, cn, Icon, ListRow, ProgressRing, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import type { LoanRepayment } from '../../data/ledger'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { DueBadge, RepaymentSheet } from './components'
import { useDeleteLoan, useDeleteRepayment, useLoans } from './hooks'

function MetaRow({
  label,
  value,
  onPress,
}: {
  label: string
  value: string
  onPress?: () => void
}) {
  const content = (
    <View className="flex-row items-center gap-4 py-1">
      <Text className="text-muted-foreground w-24 text-sm">{label}</Text>
      <Text className={cn('flex-1 text-sm font-medium', onPress && 'text-link')}>{value}</Text>
      {onPress ? <Icon name="chevron-right" size={16} className="text-muted-foreground" /> : null}
    </View>
  )
  return onPress ? (
    <Pressable onPress={onPress} className="active:opacity-70">
      {content}
    </Pressable>
  ) : (
    content
  )
}

/** Loan detail & repayments (F28, F29). Route /loans/[id] on both apps. */
export function LoanDetailScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const haptics = useHaptics()
  const loans = useLoans()
  const deleteLoan = useDeleteLoan()
  const deleteRepayment = useDeleteRepayment()

  const [repayOpen, setRepayOpen] = useState(false)
  const [editingRepayment, setEditingRepayment] = useState<LoanRepayment | null>(null)
  const [prefillAmount, setPrefillAmount] = useState<bigint | null>(null)

  const loan = id ? (loans.data?.byId.get(id) ?? null) : null

  async function handleDeleteLoan() {
    if (!loan) return
    await deleteLoan.remove(loan.id)
    router.back(ROUTES.loans)
  }

  function openNewRepayment(prefill: bigint | null = null) {
    haptics.tap()
    setEditingRepayment(null)
    setPrefillAmount(prefill)
    setRepayOpen(true)
  }

  function openEditRepayment(repayment: LoanRepayment) {
    haptics.tap()
    setEditingRepayment(repayment)
    setPrefillAmount(null)
    setRepayOpen(true)
  }

  const isLent = loan?.direction === 'lent'
  const isSettled = loan?.status === 'settled'
  const pct = loan ? Math.round(loan.progress * 100) : 0

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title="Loan"
        onBack={() => router.back(ROUTES.loans)}
        action={
          loan ? (
            <View className="flex-row gap-2">
              <IconButton
                icon="pencil"
                label="Edit loan"
                onPress={() => router.push(ROUTES.loanEdit(loan.id))}
              />
              <IconButton
                icon="trash"
                label="Delete loan"
                disabled={deleteLoan.isPending}
                onPress={() => void handleDeleteLoan()}
              />
            </View>
          ) : null
        }
      />

      {loans.isPending ? (
        <LoadingBlock />
      ) : loans.isError ? (
        <RetryBlock message="Couldn't load this loan." onRetry={() => void loans.refetch()} />
      ) : !loan ? (
        <Text className="text-muted-foreground">This loan no longer exists.</Text>
      ) : (
        <>
          <View className="bg-hero border-hero-border gap-4 rounded-xl border p-5">
            <View className="flex-row items-center gap-4">
              <ProgressRing
                percent={pct}
                size={64}
                thickness={6}
                className={isLent ? 'text-primary' : 'text-expense'}
              >
                <Icon
                  name={
                    isSettled ? 'check-circle-2' : isLent ? 'arrow-up-right' : 'arrow-down-left'
                  }
                  size={22}
                  className={isLent ? 'text-primary' : 'text-expense'}
                />
              </ProgressRing>

              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-hero-muted text-sm font-medium" numberOfLines={1}>
                  {isLent ? `Lent to ${loan.contactName}` : `Borrowed from ${loan.contactName}`}
                </Text>
                <Text
                  className="text-hero-foreground text-[36px] font-bold tabular-nums leading-tight"
                  adjustsFontSizeToFit
                  numberOfLines={1}
                >
                  {isSettled ? 'Settled' : loan.remainingLabel}
                </Text>
                {loan.remainingBaseLabel && !isSettled ? (
                  <Text className="text-hero-muted text-xs tabular-nums">
                    {loan.remainingBaseLabel}
                  </Text>
                ) : null}
              </View>
            </View>

            <View className="border-hero-border flex-row justify-between border-t pt-3">
              <View className="gap-0.5">
                <Text className="text-hero-muted text-xs">Principal</Text>
                <Text className="text-hero-foreground font-semibold tabular-nums">
                  {loan.principalLabel}
                </Text>
              </View>
              <View className="items-center gap-0.5">
                <Text className="text-hero-muted text-xs">Repaid</Text>
                <Text className="text-hero-foreground font-semibold tabular-nums">
                  {loan.repaidLabel}
                </Text>
              </View>
              <View className="items-end gap-0.5">
                <Text className="text-hero-muted text-xs">Status</Text>
                <Text
                  className={cn(
                    'font-semibold capitalize',
                    isSettled ? 'text-primary' : 'text-hero-foreground',
                  )}
                >
                  {loan.status}
                </Text>
              </View>
            </View>

            {loan.overpaidLabel ? (
              <Text className="text-primary text-xs font-medium">
                Overpaid by {loan.overpaidLabel} · Excess isn’t tracked as a reverse debt
              </Text>
            ) : loan.dueLabel && !isSettled ? (
              <DueBadge state={loan.dueState} label={loan.dueLabel} />
            ) : null}
          </View>

          <View className="flex-row gap-3">
            <Button size="lg" className="flex-1 gap-2" onPress={() => openNewRepayment(null)}>
              <Icon name="hand-coins" size={20} className="text-primary-foreground" />
              <Text>{isSettled ? 'Add repayment' : 'Record repayment'}</Text>
            </Button>
            {!isSettled ? (
              <Button
                size="lg"
                variant="secondary"
                onPress={() => openNewRepayment(loan.remaining)}
              >
                <Text>Settle</Text>
              </Button>
            ) : null}
          </View>

          {loan.splitExpenseId ? (
            <Button
              variant="secondary"
              className="gap-2"
              onPress={() => router.push(ROUTES.split(loan.splitExpenseId!))}
            >
              <Icon name="users" size={18} className="text-link" />
              <Text>View split bill</Text>
            </Button>
          ) : null}

          <View className="bg-card border-border gap-2 rounded-xl border p-4">
            <MetaRow
              label="Person"
              value={loan.contactName}
              onPress={
                loan.contactDeleted ? undefined : () => router.push(ROUTES.contact(loan.contactId))
              }
            />
            <MetaRow label="Account" value={`${loan.accountName} (${loan.asset})`} />
            {loan.feeLabel ? <MetaRow label="Fee" value={loan.feeLabel} /> : null}
            <MetaRow label="Date" value={loan.openedLabel} />
            {loan.dueLabel ? <MetaRow label="Due" value={loan.dueLabel} /> : null}
            {loan.note ? <MetaRow label="Note" value={loan.note} /> : null}
          </View>

          <View className="gap-2.5">
            <Text className="text-base font-semibold">
              Repayments ({loan.repaymentViews.length})
            </Text>
            {loan.repaymentViews.length === 0 ? (
              <Text className="text-muted-foreground text-sm">No repayments recorded yet.</Text>
            ) : (
              loan.repaymentViews.map((rep) => (
                <ListRow
                  key={rep.id}
                  title={rep.note || rep.accountName}
                  subtitle={[
                    rep.note ? rep.accountName : null,
                    rep.feeLabel ? `Fee ${rep.feeLabel}` : null,
                    rep.dateLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  leading={
                    <View className="bg-secondary h-11 w-11 items-center justify-center rounded-md">
                      <Icon
                        name="hand-coins"
                        size={18}
                        className={isLent ? 'text-link' : 'text-expense'}
                      />
                    </View>
                  }
                  trailing={
                    <Text
                      className={cn(
                        'font-semibold tabular-nums',
                        isLent ? 'text-income' : 'text-expense',
                      )}
                    >
                      {isLent ? `+${rep.amountLabel}` : `-${rep.amountLabel}`}
                    </Text>
                  }
                  onPress={() => openEditRepayment(rep)}
                />
              ))
            )}
          </View>

          <RepaymentSheet
            open={repayOpen}
            loan={loan}
            repayment={editingRepayment}
            prefillAmount={prefillAmount}
            onClose={() => setRepayOpen(false)}
            onDelete={(repId) => void deleteRepayment.remove(repId)}
          />
        </>
      )}
    </Screen>
  )
}
