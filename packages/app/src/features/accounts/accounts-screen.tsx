import { Button, Icon, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { FormError } from '../auth/components'
import { AccountRow, IconButton, LoadingBlock, NetWorthCard, RetryBlock } from './components'
import { useNetWorth, useReorderAccounts } from './hooks'

/** Money tab (F4, F6): net worth and active accounts; loans join later. Route /money on both apps. */
export function AccountsScreen() {
  const router = useAppRouter()
  const { data, isPending, isError, refetch } = useNetWorth()
  const active = data?.active ?? []
  const reorder = useReorderAccounts(active)

  return (
    <Screen className="gap-6">
      <AppTopBar
        title="Money"
        action={
          active.length > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={reorder.isReordering ? reorder.done : reorder.start}
            >
              <Text className="text-link font-semibold">
                {reorder.isReordering ? 'Done' : 'Reorder'}
              </Text>
            </Button>
          ) : null
        }
      />

      {isPending ? (
        <LoadingBlock />
      ) : isError || !data ? (
        <RetryBlock message="Couldn't load your accounts." onRetry={() => void refetch()} />
      ) : (
        <>
          <NetWorthCard totalLabel={data.totalLabel} missingRates={data.missingRates} />

          <View className="gap-2.5">
            <FormError message={reorder.error} />
            {active.map((account, i) => (
              <AccountRow
                key={account.id}
                account={account}
                onPress={
                  reorder.isReordering ? undefined : () => router.push(ROUTES.account(account.id))
                }
                trailing={
                  reorder.isReordering ? (
                    <View className="flex-row gap-2">
                      <IconButton
                        icon="chevron-up"
                        label={`Move ${account.name} up`}
                        disabled={i === 0}
                        onPress={() => reorder.moveUp(account.id)}
                      />
                      <IconButton
                        icon="chevron-down"
                        label={`Move ${account.name} down`}
                        disabled={i === active.length - 1}
                        onPress={() => reorder.moveDown(account.id)}
                      />
                    </View>
                  ) : undefined
                }
              />
            ))}
            {active.length === 0 ? (
              <Text className="text-muted-foreground">
                No active accounts. Add one to get started.
              </Text>
            ) : null}
          </View>

          {!reorder.isReordering ? (
            <View className="gap-3">
              <Button className="gap-2" onPress={() => router.push(ROUTES.accountNew)}>
                <Icon name="plus" size={20} className="text-primary-foreground" />
                <Text>Add account</Text>
              </Button>
              {data.archived.length > 0 ? (
                <Button variant="secondary" onPress={() => router.push(ROUTES.accountsArchived)}>
                  <Text>Archived ({data.archived.length})</Text>
                </Button>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  )
}
