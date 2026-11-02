import {
  ACCOUNT_COLORS,
  ACCOUNT_ICONS,
  ACCOUNT_TYPE_LABELS,
  CUSTOM_ACCOUNT_ASSETS,
  CUSTOM_ACCOUNT_TYPES,
  type AccountFormInput,
  type AccountFormValues,
} from '@spendy/core'
import {
  AccountMark,
  Button,
  Choice,
  Field,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Text,
} from '@spendy/ui'
import { View } from 'react-native'
import { Controller, type Control } from 'react-hook-form'

import { AppearanceFields } from '../../components/appearance-fields'
import { FormInput } from '../../components/form-input'
import { FormError } from '../auth/components'
import { LoadingBlock, RetryBlock } from './components'
import { useAddAccount } from './form-hooks'

type FormControl = Control<AccountFormInput, unknown, AccountFormValues>

const CURRENCY_LABELS = { BDT: 'Bangladeshi Taka (৳)', USD: 'US Dollar ($)' } as const

/** Add account (F4, F7). Route /accounts/new on both apps. */
export function AddAccountScreen() {
  const add = useAddAccount()

  return (
    <Screen
      className="gap-6"
      footer={
        add.step === 'details' ? (
          <View className="gap-3">
            <FormError message={add.error} />
            <Button size="lg" onPress={add.submit} loading={add.isSubmitting}>
              <Text>Add account</Text>
            </Button>
          </View>
        ) : undefined
      }
    >
      <ScreenHeader
        title={add.step === 'pick' ? 'Add account' : (add.template?.name ?? 'Custom account')}
        onBack={add.back}
      />

      {add.step === 'pick' ? (
        <View className="gap-2.5">
          <Text className="text-muted-foreground">Where do you keep this money?</Text>
          {add.templates.isPending ? (
            <LoadingBlock />
          ) : add.templates.isError ? (
            <RetryBlock
              message="Couldn't load account types."
              onRetry={() => void add.templates.refetch()}
            />
          ) : (
            <>
              {add.templates.data.map((template) => (
                <ListRow
                  key={template.id}
                  title={template.name}
                  subtitle={template.asset.code}
                  leading={<AccountMark icon={template.icon} color={template.color} />}
                  trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
                  onPress={() => add.pick(template)}
                />
              ))}
              <ListRow
                title="Custom"
                subtitle="Any other cash, wallet or bank account"
                leading={<AccountMark icon="plus" color="#64748B" />}
                trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
                onPress={() => add.pick(null)}
              />
            </>
          )}
        </View>
      ) : (
        <View className="gap-5">
          <FormInput control={add.form.control} name="name" label="Account name" autoFocus />
          {add.isCustom ? <CustomFields control={add.form.control} /> : null}
          <AppearanceFields
            control={add.form.control}
            icons={ACCOUNT_ICONS}
            colors={ACCOUNT_COLORS}
          />
          <FormInput
            control={add.form.control}
            name="openingBalance"
            label={`Current balance (${add.currency.code})`}
            hint="What's in it right now. Leave empty for 0. Fix it later with Reconcile."
            placeholder="0"
            keyboardType="decimal-pad"
            inputMode="decimal"
            className="tabular-nums"
            onSubmitEditing={add.submit}
          />
        </View>
      )}
    </Screen>
  )
}

function CustomFields({ control }: { control: FormControl }) {
  return (
    <>
      <Controller
        control={control}
        name="type"
        render={({ field }) => (
          <Field label="Type">
            <View role="radiogroup" className="gap-2.5">
              {CUSTOM_ACCOUNT_TYPES.map((type) => (
                <Choice
                  key={type}
                  selected={field.value === type}
                  onPress={() => field.onChange(type)}
                  title={ACCOUNT_TYPE_LABELS[type]}
                />
              ))}
            </View>
          </Field>
        )}
      />
      <Controller
        control={control}
        name="asset"
        render={({ field }) => (
          <Field label="Currency" hint="Can't be changed later.">
            <View role="radiogroup" className="gap-2.5">
              {CUSTOM_ACCOUNT_ASSETS.map((code) => (
                <Choice
                  key={code}
                  selected={field.value === code}
                  onPress={() => field.onChange(code)}
                  title={CURRENCY_LABELS[code]}
                />
              ))}
            </View>
          </Field>
        )}
      />
    </>
  )
}
