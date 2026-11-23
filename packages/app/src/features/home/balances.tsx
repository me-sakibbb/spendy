import { AccountMark, Icon, Text } from '@spendy/ui'
import { Pressable, ScrollView, View } from 'react-native'

import { SectionHeader } from './components'
import type { HomeAccountBalance, LowCashAlertView } from './hooks'

type HomeBalancesProps = {
  accounts: HomeAccountBalance[] | null
  lowCash: LowCashAlertView | null
  onOpenAccount: (id: string) => void
  onOpenMoney: () => void
}

/**
 * Low cash alert banner + horizontal strip of pinned account balances, shown above Quick Log
 * on Home. Accounts default to Cash, Mobile wallet and Bank, toggled per account in Edit account.
 */
export function HomeBalances({ accounts, lowCash, onOpenAccount, onOpenMoney }: HomeBalancesProps) {
  const hasAccounts = Boolean(accounts && accounts.length > 0)
  if (!lowCash && !hasAccounts) return null

  return (
    <View className="gap-3">
      {lowCash ? (
        <Pressable
          onPress={lowCash.accountId ? () => onOpenAccount(lowCash.accountId!) : onOpenMoney}
          accessibilityRole="button"
          accessibilityLabel={`Running low on cash. ${lowCash.subtitle}`}
          className="flex-row items-center gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 active:opacity-80"
        >
          <View className="h-9 w-9 items-center justify-center rounded-lg bg-amber-500/20">
            <Icon name="alert-circle" size={18} color="#F59E0B" />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-sm font-semibold text-amber-600 dark:text-amber-400">
              Running low on cash
            </Text>
            <Text className="text-muted-foreground text-xs" numberOfLines={1}>
              {lowCash.subtitle}
            </Text>
          </View>
          <Icon name="chevron-right" size={16} className="text-muted-foreground" />
        </Pressable>
      ) : null}

      {hasAccounts && accounts ? (
        <View className="gap-1">
          <SectionHeader title="Balances" actionLabel="Accounts" onAction={onOpenMoney} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row gap-2.5 pr-1"
          >
            {accounts.map((account) => (
              <Pressable
                key={account.id}
                onPress={() => onOpenAccount(account.id)}
                accessibilityRole="button"
                accessibilityLabel={`${account.name}: ${account.balanceLabel}`}
                className="bg-card border-border min-w-[144px] max-w-[180px] gap-2.5 rounded-xl border p-3.5 active:opacity-80"
              >
                <View className="flex-row items-center gap-2">
                  <AccountMark icon={account.icon} color={account.color} className="h-7 w-7" />
                  <Text
                    className="text-muted-foreground flex-1 text-xs font-medium"
                    numberOfLines={1}
                  >
                    {account.name}
                  </Text>
                </View>
                <Text
                  className="text-foreground text-base font-bold tabular-nums tracking-tight"
                  adjustsFontSizeToFit
                  numberOfLines={1}
                >
                  {account.balanceLabel}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
}
