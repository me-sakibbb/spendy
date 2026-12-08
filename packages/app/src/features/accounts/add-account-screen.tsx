import {
  ACCOUNT_COLORS,
  ACCOUNT_GROUP_META,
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
  Chip,
  Choice,
  Field,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Text,
} from '@spendy/ui'
import { ScrollView, View } from 'react-native'
import { Controller, type Control } from 'react-hook-form'

import { AppearanceFields } from '../../components/appearance-fields'
import { FormInput } from '../../components/form-input'
import { FormError } from '../auth/components'
import { LoadingBlock, RetryBlock } from './components'
import { useAddAccount } from './form-hooks'

type FormControl = Control<AccountFormInput, unknown, AccountFormValues>

const CURRENCY_LABELS = { BDT: 'Bangladeshi Taka (৳)', USD: 'US Dollar ($)' } as const

function templateSubtitle(type: string, assetCode: string): string {
  if (type === 'virtual_card') return 'USD or BDT'
  if (type === 'stock_broker') return 'US (USD) & DSE (BDT)'
  if (type === 'transit_card') return 'Rapid Pass · BDT'
  return assetCode
}

/** Add account (F4, F7). Route /accounts/new on both apps. */
export function AddAccountScreen() {
  const add = useAddAccount()

  const namePlaceholder =
    add.template?.type === 'transit_card'
      ? 'e.g. Rapid Pass, MRT Pass'
      : add.template?.type === 'virtual_card'
        ? 'e.g. RedotPay, Payoneer, EBL Aqua'
        : add.template?.type === 'stock_broker'
          ? 'e.g. Stocks, IBKR, DSE'
          : undefined

  const balanceHint =
    add.template?.type === 'stock_broker'
      ? 'Uninvested cash in this brokerage (optional). You can add US or DSE stock holdings next.'
      : "What's in it right now. Leave empty for 0. Fix it later with Reconcile."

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
        title={
          add.step === 'pick'
            ? 'Add account'
            : add.step === 'pick-group' && add.pickedGroupType
              ? ACCOUNT_GROUP_META[add.pickedGroupType].label
              : (add.template?.name ?? 'Custom account')
        }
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
              {add.topLevelEntries.map((entry) =>
                entry.kind === 'group' ? (
                  <ListRow
                    key={`group-${entry.type}`}
                    title={entry.title}
                    subtitle={entry.subtitle}
                    leading={<AccountMark icon={entry.icon} color={entry.color} />}
                    trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
                    onPress={() => add.openGroup(entry.type)}
                  />
                ) : (
                  <ListRow
                    key={entry.template.id}
                    title={entry.template.name}
                    subtitle={templateSubtitle(entry.template.type, entry.template.asset.code)}
                    leading={
                      <AccountMark icon={entry.template.icon} color={entry.template.color} />
                    }
                    trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
                    onPress={() => add.pick(entry.template)}
                  />
                ),
              )}
              <ListRow
                title="Custom"
                subtitle="Any other cash, wallet, card or bank account"
                leading={<AccountMark icon="plus" color="#64748B" />}
                trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
                onPress={() => add.pick(null)}
              />
            </>
          )}
        </View>
      ) : add.step === 'pick-group' && add.pickedGroupType ? (
        <View className="gap-2.5">
          <Text className="text-muted-foreground">
            Choose a {ACCOUNT_TYPE_LABELS[add.pickedGroupType].toLowerCase()} or add a custom one
          </Text>
          {add.groupTemplates.map((template) => (
            <ListRow
              key={template.id}
              title={template.name}
              subtitle={
                /redotpay/i.test(template.name)
                  ? 'USD · 1% conversion + 1.2% non-USD FX'
                  : template.asset.code
              }
              leading={<AccountMark icon={template.icon} color={template.color} />}
              trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
              onPress={() => add.pick(template)}
            />
          ))}
          <ListRow
            title={`Custom ${ACCOUNT_TYPE_LABELS[add.pickedGroupType].toLowerCase()}`}
            subtitle={`Any other ${ACCOUNT_TYPE_LABELS[add.pickedGroupType].toLowerCase()}`}
            leading={
              <AccountMark
                icon={ACCOUNT_GROUP_META[add.pickedGroupType].icon}
                color={ACCOUNT_GROUP_META[add.pickedGroupType].color}
              />
            }
            trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
            onPress={() =>
              add.pick(
                add.genericGroupTemplate ?? null,
                add.genericGroupTemplate ? undefined : (add.pickedGroupType ?? undefined),
              )
            }
          />
        </View>
      ) : (
        <View className="gap-5">
          <FormInput
            control={add.form.control}
            name="name"
            label="Account name"
            placeholder={namePlaceholder}
            autoFocus
          />
          {add.isCustom ? (
            <CustomFields control={add.form.control} />
          ) : add.canPickCurrency ? (
            <CurrencyField control={add.form.control} />
          ) : null}
          <AppearanceFields
            control={add.form.control}
            icons={ACCOUNT_ICONS}
            colors={ACCOUNT_COLORS}
          />
          <Field
            label="Liquidity"
            hint={
              add.autoLiquidityHint ?? 'Non-liquid assets stay out of expense & income pickers.'
            }
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              <Chip
                label={
                  add.liquidityMode !== 'auto'
                    ? 'Auto'
                    : add.isDetectingLiquidity
                      ? 'Auto · Detecting…'
                      : add.isLiquid
                        ? 'Auto · Liquid'
                        : 'Auto · Non-liquid'
                }
                selected={add.liquidityMode === 'auto'}
                onPress={add.switchLiquidityToAuto}
                leading={
                  <Icon
                    name="sparkles"
                    size={16}
                    className={
                      add.liquidityMode === 'auto'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground'
                    }
                  />
                }
              />
              <Chip
                label="Liquid"
                selected={add.liquidityMode === 'manual' && add.isLiquid}
                onPress={() => add.pickLiquidity(true)}
              />
              <Chip
                label="Non-liquid"
                selected={add.liquidityMode === 'manual' && !add.isLiquid}
                onPress={() => add.pickLiquidity(false)}
              />
            </ScrollView>
          </Field>
          <FormInput
            control={add.form.control}
            name="openingBalance"
            label={`Current balance (${add.currency.code})`}
            hint={balanceHint}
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

function CurrencyField({ control }: { control: FormControl }) {
  return (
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
      <CurrencyField control={control} />
    </>
  )
}
