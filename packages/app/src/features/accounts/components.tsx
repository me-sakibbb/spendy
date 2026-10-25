import { ACCOUNT_COLORS, ACCOUNT_ICONS } from '@spendy/core'
import {
  AccountMark,
  Button,
  cn,
  Field,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Text,
} from '@spendy/ui'
import type { ReactNode } from 'react'
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form'
import { ActivityIndicator, Linking, Pressable, View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useRouteAccountView, type AccountView } from './hooks'

const FX_ATTRIBUTION_URL = 'https://www.exchangerate-api.com'

/** Midnight hero card with the net worth total (F6). */
export function NetWorthCard({
  totalLabel,
  missingRates,
}: {
  totalLabel: string
  missingRates: string[]
}) {
  return (
    <View className="bg-hero border-hero-border gap-2 rounded-xl border p-5">
      <Text className="text-hero-muted text-sm font-medium">Net worth</Text>
      <Text
        className="text-hero-foreground text-[44px] font-bold tabular-nums leading-tight"
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {totalLabel}
      </Text>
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

/** Icon and color pickers bound to a form's `icon` and `color` fields (add and edit). */
export function AppearanceFields<T extends FieldValues, TOut extends FieldValues>({
  control,
}: {
  control: Control<T, unknown, TOut>
}) {
  return (
    <Controller
      control={control}
      name={'color' as Path<T>}
      render={({ field: color }) => (
        <>
          <Controller
            control={control}
            name={'icon' as Path<T>}
            render={({ field: icon }) => (
              <IconPicker
                value={icon.value as string}
                color={color.value as string}
                onChange={icon.onChange}
              />
            )}
          />
          <ColorPicker value={color.value as string} onChange={color.onChange} />
        </>
      )}
    />
  )
}

function IconPicker({
  value,
  color,
  onChange,
}: {
  value: string
  color: string
  onChange: (icon: string) => void
}) {
  return (
    <Field label="Icon">
      <View role="radiogroup" className="flex-row flex-wrap gap-2.5">
        {ACCOUNT_ICONS.map((icon) => (
          <Pressable
            key={icon}
            role="radio"
            aria-checked={value === icon}
            aria-label={icon}
            onPress={() => onChange(icon)}
            className={cn(
              'rounded-lg border-2 active:opacity-80',
              value === icon ? 'border-primary' : 'border-transparent',
            )}
          >
            <AccountMark icon={icon} color={color} className="h-11 w-11" />
          </Pressable>
        ))}
      </View>
    </Field>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <Field label="Color">
      <View role="radiogroup" className="flex-row flex-wrap gap-2.5">
        {ACCOUNT_COLORS.map((color) => (
          <Pressable
            key={color}
            role="radio"
            aria-checked={value.toUpperCase() === color}
            aria-label={color}
            onPress={() => onChange(color)}
            className={cn(
              'h-11 w-11 items-center justify-center rounded-full border-2 active:opacity-80',
              value.toUpperCase() === color ? 'border-foreground' : 'border-transparent',
            )}
          >
            <View className="h-8 w-8 rounded-full" style={{ backgroundColor: color }} />
          </Pressable>
        ))}
      </View>
    </Field>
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
