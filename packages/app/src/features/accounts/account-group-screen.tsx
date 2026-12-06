import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type AccountType } from '@spendy/core'
import { AccountMark, Button, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useMemo } from 'react'
import { View } from 'react-native'

import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { ActivityRow } from '../activity/components'
import { TransactionDetailsSheet } from '../activity/details-sheet'
import { useTransactionDetails, useTransactionRows } from '../activity/hooks'
import { useTransactionList } from '../transactions/hooks'
import { AccountRow, LoadingBlock, RetryBlock } from './components'
import { useAccountGroup, type AccountGroupView } from './hooks'

function parseAccountType(raw: string | undefined): AccountType | null {
  return raw && (ACCOUNT_TYPES as readonly string[]).includes(raw) ? (raw as AccountType) : null
}

/** Grouped accounts of one type (e.g. Bank accounts, Virtual cards) + combined activity. Route /accounts/group/[type]. */
export function AccountGroupScreen() {
  const router = useAppRouter()
  const rawType = useRouteParam('type')
  const accountType = parseAccountType(rawType)
  const group = useAccountGroup(accountType)

  if (!accountType) {
    return (
      <Screen className="gap-6">
        <ScreenHeader title="Accounts" onBack={() => router.back(ROUTES.money)} />
        <Text className="text-muted-foreground">Account group not found.</Text>
      </Screen>
    )
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title={group.data?.title ?? ACCOUNT_TYPE_LABELS[accountType]}
        onBack={() => router.back(ROUTES.money)}
      />

      {group.isPending ? (
        <LoadingBlock />
      ) : group.isError ? (
        <RetryBlock message="Couldn't load accounts." onRetry={() => void group.refetch()} />
      ) : !group.data ? (
        <Text className="text-muted-foreground">No active accounts in this group.</Text>
      ) : (
        <AccountGroupDetail group={group.data} />
      )}
    </Screen>
  )
}

function AccountGroupDetail({ group }: { group: AccountGroupView }) {
  const router = useAppRouter()
  const accountIds = useMemo(() => group.accounts.map((a) => a.id), [group.accounts])

  const filter = useMemo(() => {
    const end = new Date(Date.now() + 24 * 60 * 60_000).toISOString()
    const start = new Date(Date.now() - 5 * 365 * 24 * 60 * 60_000).toISOString()
    return { start, end, accountIds }
  }, [accountIds])

  const list = useTransactionList(filter)
  const transactions = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data])
  const rows = useTransactionRows(transactions)
  const details = useTransactionDetails(transactions)

  return (
    <>
      <View className="bg-card border-border items-center gap-3 rounded-xl border p-6">
        <AccountMark icon={group.icon} color={group.color} className="h-14 w-14" />
        <Text className="text-muted-foreground text-sm">
          {group.accounts.length} {group.accounts.length === 1 ? 'account' : 'accounts'}
        </Text>
        <Text className="text-4xl font-bold tabular-nums" adjustsFontSizeToFit numberOfLines={1}>
          {group.balanceLabel}
        </Text>
      </View>

      <View className="gap-2.5">
        <View className="flex-row items-center justify-between">
          <Text className="text-base font-semibold tracking-tight">Accounts</Text>
          <Button
            variant="ghost"
            size="sm"
            onPress={() => router.push(ROUTES.accountNewOfType(group.type))}
          >
            <Icon name="plus" size={16} className="text-link" />
            <Text className="text-link font-semibold">
              Add {ACCOUNT_TYPE_LABELS[group.type].toLowerCase()}
            </Text>
          </Button>
        </View>
        {group.accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            onPress={() => router.push(ROUTES.account(account.id))}
          />
        ))}
      </View>

      <View className="gap-3">
        <Text className="text-base font-semibold tracking-tight">Recent activity</Text>
        {rows.length === 0 ? (
          <Text className="text-muted-foreground text-sm">
            {list.isPending ? 'Loading activity...' : 'No transactions in this group yet.'}
          </Text>
        ) : (
          <View className="gap-2">
            {rows.slice(0, 20).map((row) => (
              <ActivityRow key={row.key} item={row} onPress={() => details.openDetails(row.id)} />
            ))}
            {list.hasNextPage ? (
              <Button
                variant="secondary"
                size="sm"
                loading={list.isFetchingNextPage}
                onPress={() => void list.fetchNextPage()}
              >
                <Text>Load more</Text>
              </Button>
            ) : null}
          </View>
        )}
      </View>

      <TransactionDetailsSheet
        details={details.selected}
        onClose={details.closeDetails}
        onEdit={details.editSelected}
        onDelete={details.deleteSelected}
      />
    </>
  )
}
