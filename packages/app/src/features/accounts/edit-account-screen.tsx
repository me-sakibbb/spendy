import { ACCOUNT_COLORS, ACCOUNT_ICONS } from '@spendy/core'
import { Button, Chip, Field, Screen, ScreenHeader, Switch, Text } from '@spendy/ui'
import { ScrollView, View } from 'react-native'
import { Controller } from 'react-hook-form'

import { AppearanceFields } from '../../components/appearance-fields'
import { FormInput } from '../../components/form-input'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { FormError } from '../auth/components'
import { AccountRoute } from './components'
import { useEditAccount } from './form-hooks'
import type { AccountView } from './hooks'

/** Edit an account's display fields (F4). Route /accounts/[id]/edit on both apps. */
export function EditAccountScreen() {
  return (
    <AccountRoute title="Edit account">
      {(account) => <EditAccount account={account} />}
    </AccountRoute>
  )
}

function EditAccount({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const edit = useEditAccount(account)

  return (
    <Screen
      className="gap-6"
      footer={
        <View className="gap-3">
          <FormError message={edit.error} />
          <Button size="lg" onPress={edit.submit} loading={edit.isSubmitting}>
            <Text>Save</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader title="Edit account" onBack={() => router.back(ROUTES.account(account.id))} />
      <FormInput control={edit.form.control} name="name" label="Account name" />
      {edit.compatibleTemplates.length > 0 ? (
        <Field
          label="Provider preset"
          hint="Links fee presets and branding without changing your balance or history."
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            {edit.compatibleTemplates.map((preset) => (
              <Chip
                key={preset.id}
                label={preset.name}
                selected={edit.templateId === preset.id}
                onPress={() => edit.pickTemplate(preset)}
              />
            ))}
            <Chip
              label="Custom"
              selected={
                edit.templateId === null ||
                (edit.genericTemplate !== null && edit.templateId === edit.genericTemplate.id)
              }
              onPress={() => edit.pickTemplate(edit.genericTemplate)}
            />
          </ScrollView>
        </Field>
      ) : null}
      <AppearanceFields control={edit.form.control} icons={ACCOUNT_ICONS} colors={ACCOUNT_COLORS} />
      <Controller
        control={edit.form.control}
        name="isLiquid"
        render={({ field }) => (
          <View className="bg-card border-border flex-row items-center gap-4 rounded-lg border p-4">
            <View className="flex-1 gap-1">
              <Text className="font-medium">Liquid asset</Text>
              <Text className="text-muted-foreground text-sm">
                Turn off for investments, FDR, gold, or locked savings to hide from expense &amp;
                income.
              </Text>
            </View>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              aria-label="Liquid asset"
            />
          </View>
        )}
      />
      <Controller
        control={edit.form.control}
        name="includeInNetWorth"
        render={({ field }) => (
          <View className="bg-card border-border flex-row items-center gap-4 rounded-lg border p-4">
            <View className="flex-1 gap-1">
              <Text className="font-medium">Count in net worth</Text>
              <Text className="text-muted-foreground text-sm">
                Turn off for money you hold for someone else.
              </Text>
            </View>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              aria-label="Count in net worth"
            />
          </View>
        )}
      />
      <Controller
        control={edit.form.control}
        name="showOnHome"
        render={({ field }) => (
          <View className="bg-card border-border flex-row items-center gap-4 rounded-lg border p-4">
            <View className="flex-1 gap-1">
              <Text className="font-medium">Show balance on Home</Text>
              <Text className="text-muted-foreground text-sm">
                Pin this account above Quick Log on the Home screen.
              </Text>
            </View>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              aria-label="Show balance on Home"
            />
          </View>
        )}
      />
      <FormInput
        control={edit.form.control}
        name="lowBalanceThreshold"
        label="Low balance alert (BDT)"
        hint="Show an alert on Home below this BDT amount. Set 0 to turn off."
        placeholder="0"
        keyboardType="decimal-pad"
      />
      <Text className="text-muted-foreground text-sm">
        Type ({account.typeLabel}) and currency ({account.asset}) can't be changed. To correct the
        balance, use Reconcile.
      </Text>
    </Screen>
  )
}
