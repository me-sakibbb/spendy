import { AccountMark, Button, cn, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useRouteAccountView, type AccountView } from './hooks'

const FX_ATTRIBUTION_URL = 'https://www.exchangerate-api.com'

/** Midnight hero card with the net worth total and accounts/loans breakdown (F6, F28). */
export function NetWorthCard({
  totalLabel,
  accountsTotalLabel,
  receivablesLabel,
  payablesLabel,
  hasLoanBalance,
  missingRates,
  onPressLoans,
}: {
  totalLabel: string
  accountsTotalLabel?: string
  receivablesLabel?: string
  payablesLabel?: string
  hasLoanBalance?: boolean
  missingRates: string[]
  onPressLoans?: () => void
}) {
  return (
    <View className="bg-hero border-hero-border gap-3 rounded-xl border p-5">
      <View className="gap-1">
        <Text className="text-hero-muted text-sm font-medium">Net worth</Text>
        <Text
          className="text-hero-foreground text-[44px] font-bold tabular-nums leading-tight"
          adjustsFontSizeToFit
          numberOfLines={1}
        >
          {totalLabel}
        </Text>
      </View>
      {hasLoanBalance && accountsTotalLabel && receivablesLabel && payablesLabel ? (
        <View className="border-hero-border flex-row gap-3 border-t pt-3">
          <View className="flex-1 gap-0.5">
            <Text className="text-hero-muted text-xs">Accounts</Text>
            <Text
              className="text-hero-foreground text-sm font-semibold tabular-nums"
              numberOfLines={1}
            >
              {accountsTotalLabel}
            </Text>
          </View>
          <Pressable
            onPress={onPressLoans}
            className="flex-1 gap-0.5 active:opacity-70"
            disabled={!onPressLoans}
          >
            <Text className="text-hero-muted text-xs">Owed to you</Text>
            <Text className="text-primary text-sm font-semibold tabular-nums" numberOfLines={1}>
              +{receivablesLabel}
            </Text>
          </Pressable>
          <Pressable
            onPress={onPressLoans}
            className="flex-1 items-end gap-0.5 active:opacity-70"
            disabled={!onPressLoans}
          >
            <Text className="text-hero-muted text-xs">You owe</Text>
            <Text className="text-expense text-sm font-semibold tabular-nums" numberOfLines={1}>
              -{payablesLabel}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {missingRates.length > 0 ? (
        <Text className="text-hero-muted text-sm">
          Partial: no rate yet for {missingRates.join(', ')}.
        </Text>
      ) : null}
      <Text
        role="link"
        className="text-hero-muted text-xs"
        onPress={() => void Linking.openURL(FX_ATTRIBUTION_URL)}
      >
        Rates by Exchange Rate API
      </Text>
    </View>
  )
}

/** An account in a list: mark, name, type and balance (with its BDT value when foreign). */
export function AccountRow({
  account,
  onPress,
  trailing,
}: {
  account: AccountView
  onPress?: () => void
  trailing?: ReactNode
}) {
  return (
    <ListRow
      title={account.name}
      subtitle={account.typeLabel}
      leading={<AccountMark icon={account.icon} color={account.color} />}
      onPress={onPress}
      trailing={
        trailing ?? (
          <View className="items-end gap-0.5">
            <Text className="font-semibold tabular-nums">{account.balanceLabel}</Text>
            {account.baseLabel ? (
              <Text className="text-muted-foreground text-xs tabular-nums">
                {account.baseLabel}
              </Text>
            ) : null}
          </View>
        )
      }
    />
  )
}

export function LoadingBlock() {
  return (
    <View className="items-center py-10">
      <ActivityIndicator className="text-primary" />
    </View>
  )
}

export function RetryBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View className="items-start gap-2">
      <Text className="text-destructive">{message}</Text>
      <Button variant="secondary" size="sm" onPress={onRetry}>
        <Text>Try again</Text>
      </Button>
    </View>
  )
}

/** Small icon button used in headers and reorder controls. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: string
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      hitSlop={4}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'bg-secondary h-11 w-11 items-center justify-center rounded-md active:opacity-70',
        disabled && 'opacity-40',
      )}
    >
      <Icon name={icon} size={20} className="text-foreground" />
    </Pressable>
  )
}

/**
 * Loads the account named by the route and renders `children` with it, or a loading or
 * not-found state inside a screen with a back button.
 */
export function AccountRoute({
  title,
  children,
}: {
  title: string
  children: (account: AccountView) => ReactNode
}) {
  const router = useAppRouter()
  const account = useRouteAccountView()

  if (account.data) return children(account.data)

  return (
    <Screen className="gap-6">
      <ScreenHeader title={title} onBack={() => router.back(ROUTES.money)} />
      {account.isPending ? (
        <LoadingBlock />
      ) : (
        <Text className="text-muted-foreground">
          {account.isError ? "Couldn't load this account." : 'This account no longer exists.'}
        </Text>
      )}
    </Screen>
  )
}
