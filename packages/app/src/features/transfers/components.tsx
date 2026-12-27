import { displayAssetCode, type EntryKind } from '@spendy/core'
import { AmountKeypad, Button, Chip, cn, Field, Screen, ScreenHeader, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { FxRatePill } from '../../components/fx-rate-pill'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { AccountChips, TypeControl } from '../transactions/components'
import type { AmountTarget, TransferEditor } from './form-hooks'

/** One of the amounts the keypad can type into; the active one is outlined. */
function AmountTile({
  label,
  value,
  active,
  onPress,
}: {
  label: string
  value: string
  active: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      role="button"
      aria-label={`${label} ${value}`}
      aria-pressed={active}
      onPress={onPress}
      className={cn(
        'bg-card min-h-14 flex-1 justify-center gap-0.5 rounded-lg border px-3.5 py-2 active:opacity-80',
        active ? 'border-primary' : 'border-border',
      )}
    >
      <Text className="text-muted-foreground text-[13px]">{label}</Text>
      <Text className="text-base font-semibold tabular-nums" numberOfLines={1}>
        {value}
      </Text>
    </Pressable>
  )
}

/** Transfer add and edit form body (F16, F17); all state comes from useTransferEditor. */
export function TransferForm({
  title,
  headerAction,
  banner,
  onBack,
  onEntryKind,
  editor,
}: {
  title: string
  headerAction?: ReactNode
  banner?: ReactNode
  onBack?: () => void
  /** Offers Expense and Income in the type switch (Add screen only). */
  onEntryKind?: (kind: EntryKind) => void
  editor: TransferEditor
}) {
  const { errors } = editor.form.formState
  const receivedLabel = `Received${editor.toAsset ? ` in ${displayAssetCode(editor.toAsset)}` : ''}`
  const heading: Record<AmountTarget, { label: string; value: string }> = {
    amount: { label: 'Amount', value: editor.amountLabel },
    received: { label: receivedLabel, value: editor.receivedLabel },
    fee: { label: 'Fee', value: editor.feeLabel },
  }
  const active = heading[editor.target]
  const amountError =
    errors.amount?.message ?? errors.receivedAmount?.message ?? errors.fee?.message

  return (
    <Screen
      className="gap-5"
      footer={
        <View className="gap-3">
          <FormError message={editor.error} />
          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>Save</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader title={title} onBack={onBack} action={headerAction} />
      {banner}

      {editor.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          {onEntryKind ? (
            <TypeControl
              value="transfer"
              withTransfer
              onChange={(kind) => (kind === 'transfer' ? undefined : onEntryKind(kind))}
            />
          ) : null}

          <View className="items-center gap-1 py-2">
            <Text className="text-muted-foreground text-sm">{active.label}</Text>
            <Text
              role="heading"
              aria-label={`${active.label} ${active.value}`}
              className="text-[44px] font-bold tabular-nums leading-tight"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {active.value}
            </Text>
            {amountError ? (
              <Text role="alert" className="text-destructive text-sm">
                {amountError}
              </Text>
            ) : editor.rateLabel ? (
              <Text className="text-muted-foreground text-sm tabular-nums">{editor.rateLabel}</Text>
            ) : null}
            {editor.fromFx.isForeign || editor.toFx.isForeign ? (
              <View className="mt-1 w-full items-center gap-1.5">
                {editor.fromFx.isForeign ? (
                  <FxRatePill
                    fx={editor.fromFx}
                    amountMinor={editor.sentMinor}
                    scale={editor.fromScale}
                    labelPrefix={
                      !editor.sameForeignAsset && editor.toFx.isForeign ? 'From' : undefined
                    }
                  />
                ) : null}
                {editor.toFx.isForeign && !editor.sameForeignAsset ? (
                  <FxRatePill
                    fx={editor.toFx}
                    amountMinor={editor.receivedMinor}
                    scale={editor.toScale}
                    labelPrefix={editor.fromFx.isForeign ? 'To' : undefined}
                  />
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="flex-row gap-2.5">
            <AmountTile
              label="Amount"
              value={editor.amountLabel}
              active={editor.target === 'amount'}
              onPress={() => editor.setTarget('amount')}
            />
            {editor.crossCurrency ? (
              <AmountTile
                label={receivedLabel}
                value={editor.receivedLabel}
                active={editor.target === 'received'}
                onPress={() => editor.setTarget('received')}
              />
            ) : null}
            <AmountTile
              label="Fee"
              value={editor.feeLabel}
              active={editor.target === 'fee'}
              onPress={editor.pickCustomFee}
            />
          </View>

          <AmountKeypad onKey={editor.pressKey} decimalDisabled={editor.decimalDisabled} />

          <Field label="From" error={errors.fromAccountId?.message}>
            <AccountChips
              accounts={editor.accountOptions}
              selectedId={editor.fromAccountId}
              selectedAsset={editor.fromAsset}
              onPick={editor.pickFrom}
            />
          </Field>

          <Field label="To" error={errors.toAccountId?.message}>
            <AccountChips
              accounts={editor.accountOptions.filter((a) => a.id !== editor.fromAccountId)}
              selectedId={editor.toAccountId}
              selectedAsset={editor.toAsset}
              onPick={editor.pickTo}
            />
          </Field>

          <Field
            label="Fee"
            hint="Taken from the From account and counted as spending under Fees & Charges."
          >
            <View className="flex-row flex-wrap gap-2">
              <Chip
                label="No fee"
                selected={editor.feeChoice.type === 'none'}
                onPress={editor.pickNoFee}
              />
              {editor.presetOptions.map((preset) => (
                <Chip
                  key={preset.id}
                  label={preset.name}
                  selected={
                    editor.feeChoice.type === 'preset' && editor.feeChoice.presetId === preset.id
                  }
                  onPress={() => editor.pickPreset(preset.id)}
                />
              ))}
              <Chip
                label="Custom"
                selected={editor.feeChoice.type === 'custom'}
                onPress={editor.pickCustomFee}
              />
            </View>
          </Field>

          <FormInput
            control={editor.form.control}
            name="note"
            label="Note (optional)"
            placeholder="e.g. Cash for the week"
            maxLength={500}
          />

          <DateTimeField
            label="Date (optional)"
            mode="datetime"
            value={editor.occurredAt}
            displayValue={editor.occurredAtLabel}
            onChange={editor.setOccurredAt}
            maximumDate={editor.maxDate}
            error={errors.occurredAt?.message}
          />

          {editor.canDelete ? (
            <Button variant="ghost" onPress={editor.remove} disabled={editor.isDeleting}>
              <Text className="text-destructive">Delete transfer</Text>
            </Button>
          ) : null}
        </>
      )}
    </Screen>
  )
}
