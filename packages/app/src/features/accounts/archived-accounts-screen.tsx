import { Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { AccountRow, LoadingBlock, RetryBlock } from './components'
import { useNetWorth } from './hooks'

/** Archived accounts (F5); open one to unarchive it. Route /accounts/archived on both apps. */
export function ArchivedAccountsScreen() {
  const router = useAppRouter()
  const { data, isPending, isError, refetch } = useNetWorth()

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Archived accounts" onBack={() => router.back(ROUTES.money)} />
      {isPending ? (
        <LoadingBlock />
      ) : isError || !data ? (
        <RetryBlock message="Couldn't load your accounts." onRetry={() => void refetch()} />
      ) : data.archived.length === 0 ? (
        <Text className="text-muted-foreground">No archived accounts.</Text>
      ) : (
        <View className="gap-2.5">
          <Text className="text-muted-foreground text-sm">
            Not counted in net worth. Open one to unarchive it.
          </Text>
          {data.archived.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              onPress={() => router.push(ROUTES.account(account.id))}
              trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
            />
          ))}
        </View>
      )}
    </Screen>
  )
}
