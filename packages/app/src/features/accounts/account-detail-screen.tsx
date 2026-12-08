import { isPortfolioAccount } from '@spendy/core'
import { AccountMark, Button, ConfirmDialog, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useMemo } from 'react'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { ActivityRow } from '../activity/components'
import { TransactionDetailsSheet } from '../activity/details-sheet'
import { useTransactionDetails, useTransactionRows } from '../activity/hooks'
import { FormError } from '../auth/components'
import { CryptoPortfolioSection } from '../crypto/components'
import { StockPortfolioSection } from '../crypto/stock-components'
import { AccountNotificationSection, AccountSmsSection } from '../sms'
import { useTransactionList } from '../transactions/hooks'
import { AccountRoute } from './components'
import { useArchiveAccount, useDeleteAccount, type AccountView } from './hooks'

/** One account: balance, crypto portfolio (F33-F34), actions and recent activity (F5). Route /accounts/[id] on both apps. */
export function AccountDetailScreen() {
  return (
    <AccountRoute title="Account">{(account) => <AccountDetail account={account} />}</AccountRoute>
  )
}

function AccountDetail({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const archive = useArchiveAccount(account)
  const deletion = useDeleteAccount(account)
  const isCrypto = account.type === 'crypto_exchange'
  const isStock = account.type === 'stock_broker'

  // Recent history for this account (last 5 years, paged by keyset).
  const filter = useMemo(() => {
    const end = new Date(Date.now() + 24 * 60 * 60_000).toISOString()
    const start = new Date(Date.now() - 5 * 365 * 24 * 60 * 60_000).toISOString()
    return { start, end, accountIds: [account.id] }
  }, [account.id])
  const list = useTransactionList(filter)
  const transactions = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data])
  const rows = useTransactionRows(transactions)
  const details = useTransactionDetails(transactions)

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title={account.name}
        onBack={() =>
          router.back(
            account.archived
              ? ROUTES.accountsArchived
              : !isPortfolioAccount(account.type)
                ? ROUTES.accountGroup(account.type)
                : ROUTES.money,
          )
        }
        action={
          <Button
            variant="ghost"
            size="sm"
            onPress={() => router.push(ROUTES.accountEdit(account.id))}
          >
            <Text className="text-link font-semibold">Edit</Text>
          </Button>
        }
      />

      {isCrypto ? (
        <CryptoPortfolioSection account={account} />
      ) : isStock ? (
        <StockPortfolioSection account={account} />
      ) : (
        <>
          <View className="bg-card border-border items-center gap-3 rounded-xl border p-6">
            <AccountMark icon={account.icon} color={account.color} className="h-14 w-14" />
            <Text className="text-muted-foreground text-sm">
              {account.typeLabel} · {account.asset}
              {!account.isLiquid ? ' · Non-liquid' : ''}
              {account.archived ? ' · Archived' : ''}
              {!account.includeInNetWorth ? ' · Not in net worth' : ''}
            </Text>
            <Text
              className="text-4xl font-bold tabular-nums"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {account.balanceLabel}
            </Text>
            {account.baseLabel ? (
              <Text className="text-muted-foreground tabular-nums">{account.baseLabel}</Text>
            ) : null}
          </View>

          {!account.archived ? (
            <Button
              variant="secondary"
              className="gap-2"
              onPress={() => router.push(ROUTES.accountReconcile(account.id))}
            >
              <Icon name="scale" size={20} className="text-secondary-foreground" />
              <Text>Reconcile balance</Text>
            </Button>
          ) : null}

          <AccountSmsSection account={account} />
        </>
      )}

      <AccountNotificationSection account={account} />

      {/* Recent transactions / trades for this account */}
      <View className="gap-3">
        <Text className="text-base font-semibold tracking-tight">Recent activity</Text>
        {rows.length === 0 ? (
          <Text className="text-muted-foreground text-sm">
            {list.isPending ? 'Loading activity...' : 'No transactions on this account yet.'}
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

      <View className="gap-3">
        <FormError message={archive.confirming ? null : archive.error} />
        <FormError message={deletion.confirming ? null : deletion.error} />
        <Button
          variant="secondary"
          className="gap-2"
          onPress={archive.request}
          loading={account.archived && archive.isPending}
        >
          <Icon
            name={account.archived ? 'archive-restore' : 'archive'}
            size={20}
            className="text-secondary-foreground"
          />
          <Text>{account.archived ? 'Unarchive' : 'Archive'}</Text>
        </Button>
        <Button
          variant="ghost"
          className="gap-2"
          onPress={deletion.request}
          disabled={deletion.isPending}
        >
          <Icon name="trash" size={18} className="text-destructive" />
          <Text className="text-destructive">Delete account</Text>
        </Button>
      </View>

      <TransactionDetailsSheet
        details={details.selected}
        onClose={details.closeDetails}
        onEdit={details.editSelected}
        onDelete={details.deleteSelected}
      />

      <ConfirmDialog
        open={archive.confirming}
        title={`Archive ${account.name}?`}
        message={
          archive.hasBalance
            ? `It still holds ${account.balanceLabel}, which will no longer count in your net worth. Reconcile it to 0 first if the money has moved.`
            : 'It will be hidden from your accounts and net worth. History is kept, and you can unarchive it any time.'
        }
        confirmLabel="Archive"
        destructive={archive.hasBalance}
        loading={archive.isPending}
        onConfirm={archive.confirm}
        onCancel={archive.cancel}
      />

      <ConfirmDialog
        open={deletion.confirming}
        title={`Delete ${account.name}?`}
        message={
          deletion.hasBalance
            ? `It still holds ${account.balanceLabel}, which will be removed from your net worth. Past transactions will stay in Activity and reports as "Deleted account".`
            : 'This account will be removed from your accounts and net worth. Past transactions will stay in Activity and reports as "Deleted account".'
        }
        confirmLabel="Delete"
        destructive
        loading={deletion.isPending}
        onConfirm={deletion.confirm}
        onCancel={deletion.cancel}
      />
    </Screen>
  )
}
