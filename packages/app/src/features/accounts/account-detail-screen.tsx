import { AccountMark, Button, ConfirmDialog, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { FormError } from '../auth/components'
import { AccountRoute } from './components'
import { useArchiveAccount, type AccountView } from './hooks'

/** One account: balance and actions (F5). Route /accounts/[id] on both apps. */
export function AccountDetailScreen() {
  return (
    <AccountRoute title="Account">{(account) => <AccountDetail account={account} />}</AccountRoute>
  )
}

function AccountDetail({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const archive = useArchiveAccount(account)

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title={account.name}
        onBack={() => router.back(account.archived ? ROUTES.accountsArchived : ROUTES.money)}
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

      <View className="bg-card border-border items-center gap-3 rounded-xl border p-6">
        <AccountMark icon={account.icon} color={account.color} className="h-14 w-14" />
        <Text className="text-muted-foreground text-sm">
          {account.typeLabel} · {account.asset}
          {account.archived ? ' · Archived' : ''}
          {!account.includeInNetWorth ? ' · Not in net worth' : ''}
        </Text>
        <Text className="text-4xl font-bold tabular-nums" adjustsFontSizeToFit numberOfLines={1}>
          {account.balanceLabel}
        </Text>
        {account.baseLabel ? (
          <Text className="text-muted-foreground tabular-nums">{account.baseLabel}</Text>
        ) : null}
      </View>

      <View className="gap-3">
        <FormError message={archive.confirming ? null : archive.error} />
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
      </View>

      <Text className="text-muted-foreground text-sm">
        Transaction history for this account arrives with transactions.
      </Text>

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
    </Screen>
  )
}
