import { Button, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { FormError } from '../auth/components'
import { AccountRoute } from './components'
import { useReconcileAccount } from './form-hooks'
import type { AccountView } from './hooks'

/** Reconcile (F5). Route /accounts/[id]/reconcile on both apps. */
export function ReconcileScreen() {
  return (
    <AccountRoute title="Reconcile">{(account) => <Reconcile account={account} />}</AccountRoute>
  )
}

function Reconcile({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const reconcile = useReconcileAccount(account)

  return (
    <Screen
      className="gap-6"
      footer={
        <View className="gap-3">
          <FormError message={reconcile.error} />
          <Button size="lg" onPress={reconcile.submit} loading={reconcile.isSubmitting}>
            <Text>Save balance</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader
        title={`Reconcile ${account.name}`}
        onBack={() => router.back(ROUTES.account(account.id))}
      />
      <View className="gap-1">
        <Text className="text-muted-foreground text-sm">Spendy thinks you have</Text>
        <Text className="text-2xl font-semibold tabular-nums">{account.balanceLabel}</Text>
      </View>
      <FormInput
        control={reconcile.form.control}
        name="actualBalance"
        label={`Actual balance (${account.asset})`}
        hint={
          reconcile.differenceLabel ?? 'Check your wallet or app and enter what is really there.'
        }
        placeholder="0"
        keyboardType="decimal-pad"
        inputMode="decimal"
        className="tabular-nums"
        autoFocus
      />
      <FormInput
        control={reconcile.form.control}
        name="note"
        label="Note (optional)"
        placeholder="e.g. Forgot to log some cash spending"
        onSubmitEditing={reconcile.submit}
      />
      <Text className="text-muted-foreground text-sm">
        The difference is saved as an adjustment. It doesn't count as income or spending.
      </Text>
    </Screen>
  )
}
