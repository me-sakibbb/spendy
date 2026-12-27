import {
  AccountMark,
  AmountKeypad,
  Button,
  Chip,
  Field,
  Icon,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Switch,
  TagInput,
  Text,
} from '@spendy/ui'
import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_KINDS,
  displayAssetCode,
  isPortfolioAccount,
  RECURRING_FREQ_LABELS,
  type ActivityKind,
} from '@spendy/core'
import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { FxRatePill } from '../../components/fx-rate-pill'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { CategoryChip, CategoryChipGroups } from '../categories/components'
import { DisbursementEditor } from '../receivables/components'
import { SplitBillSection } from '../splits/components'
import type { Account } from '../accounts/hooks'
import { KIND_OPTIONS, type TransactionEditor } from './form-hooks'

const ACTIVITY_KIND_OPTIONS = ACTIVITY_KINDS.map((kind) => ({
  value: kind,
  label: ACTIVITY_KIND_LABELS[kind],
}))

/**
 * The Add screen's type switch. With Transfer (F16) it offers all three types; edits only switch
 * between expense and income.
 */
export function TypeControl({
  value,
  onChange,
  withTransfer,
}: {
  value: ActivityKind
  onChange: (kind: ActivityKind) => void
  withTransfer: boolean
}) {
  return (
    <SegmentedControl
      label="Type"
      options={withTransfer ? ACTIVITY_KIND_OPTIONS : KIND_OPTIONS}
      value={value}
      onChange={onChange}
    />
  )
}

/**
 * A horizontal row of account chips for picking one account.
 * All accounts and portfolio holdings render inline in a single row (no group or holding dropdowns).
 */
export function AccountChips({
  accounts,
  selectedId,
  selectedAsset,
  onPick,
  leading,
}: {
  accounts: Account[]
  selectedId: string
  selectedAsset?: string
  onPick: (id: string, asset?: string) => void
  /** Optional chip placed at the start of the row (e.g. "None" on loans). */
  leading?: ReactNode
}) {
  if (accounts.length === 0 && !leading) {
    return <Text className="text-muted-foreground">Add an account on the Money tab first.</Text>
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-2"
    >
      {leading}
      {accounts.flatMap((account) => {
        if (!isPortfolioAccount(account.type)) {
          return [
            <Chip
              key={account.id}
              label={account.name}
              selected={account.id === selectedId}
              onPress={() => onPick(account.id, account.asset)}
              leading={
                <AccountMark
                  icon={account.icon}
                  color={account.color}
                  className="h-6 w-6 rounded-full"
                />
              }
            />,
          ]
        }

        const sortedHoldings = [...account.holdings].sort((a, b) => {
          const aNonZero = a.balance !== 0n ? 0 : 1
          const bNonZero = b.balance !== 0n ? 0 : 1
          if (aNonZero !== bNonZero) return aNonZero - bNonZero
          if (a.asset === account.asset) return -1
          if (b.asset === account.asset) return 1
          return a.asset.localeCompare(b.asset)
        })

        return sortedHoldings.map((h) => {
          const isSelected =
            account.id === selectedId &&
            (selectedAsset === undefined ? h.asset === account.asset : selectedAsset === h.asset)
          return (
            <Chip
              key={`${account.id}:${h.asset}`}
              label={`${account.name} · ${displayAssetCode(h.asset)}`}
              selected={isSelected}
              onPress={() => onPick(account.id, h.asset)}
              leading={
                <AccountMark
                  icon={account.icon}
                  color={account.color}
                  className="h-6 w-6 rounded-full"
                />
              }
            />
          )
        })
      })}
    </ScrollView>
  )
}

/** Quick add (F8) and edit (F9) form body; all state comes from useTransactionEditor. */
export function TransactionForm({
  title,
  headerAction,
  banner,
  onBack,
  onTransfer,
  editor,
}: {
  title: string
  headerAction?: ReactNode
  banner?: ReactNode
  onBack?: () => void
  /** Offers Transfer in the type switch (Add screen only). */
  onTransfer?: () => void
  editor: TransactionEditor
}) {
  const { errors } = editor.form.formState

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
          <TypeControl
            value={editor.kind}
            withTransfer={Boolean(onTransfer)}
            onChange={(kind) => (kind === 'transfer' ? onTransfer?.() : editor.setKind(kind))}
          />

          <View className="items-center gap-1 py-2">
            <Text
              role="heading"
              aria-label={`Amount ${editor.amountLabel}`}
              className="text-[44px] font-bold tabular-nums leading-tight"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {editor.amountLabel}
            </Text>
            {errors.amount?.message ? (
              <Text role="alert" className="text-destructive text-sm">
                {errors.amount.message}
              </Text>
            ) : null}
            <FxRatePill
              fx={editor.fx}
              amountMinor={editor.parsedAmountMinor}
              scale={editor.accountScale}
            />
          </View>

          <AmountKeypad onKey={editor.pressKey} decimalDisabled={editor.decimalDisabled} />

          <FormInput
            control={editor.form.control}
            name="note"
            label="Note"
            placeholder="e.g. Lunch at Sultan’s Dine"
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

          <Field
            label="Account"
            hint={editor.accountHint ?? undefined}
            error={errors.accountId?.message}
          >
            <AccountChips
              accounts={editor.accountOptions}
              selectedId={editor.accountId}
              selectedAsset={editor.asset}
              onPick={editor.pickAccount}
            />
          </Field>

          {editor.canHaveFee ? (
            <FormInput
              control={editor.form.control}
              name="fee"
              label={`Transaction fee (${editor.asset})`}
              hint="Taken from this account and counted under Fees & Charges."
              placeholder="0"
              keyboardType="decimal-pad"
            />
          ) : null}

          <Field
            label="Category"
            hint={editor.autoHint ?? undefined}
            error={errors.categoryId?.message}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              <Chip
                label={
                  editor.categoryMode !== 'auto'
                    ? 'Auto'
                    : editor.isDetectingCategory
                      ? 'Auto · Detecting…'
                      : editor.autoDetectedName
                        ? `Auto · ${editor.autoDetectedName}`
                        : 'Auto'
                }
                selected={editor.categoryMode === 'auto'}
                onPress={editor.switchToAuto}
                leading={
                  <Icon
                    name="sparkles"
                    size={16}
                    className={
                      editor.categoryMode === 'auto'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground'
                    }
                  />
                }
              />
              {editor.categoryOptions.quick.map((category) => (
                <CategoryChip
                  key={category.id}
                  category={category}
                  selected={editor.categoryMode === 'manual' && category.id === editor.categoryId}
                  onPress={() => editor.pickCategory(category.id)}
                />
              ))}
              {/* A manual pick from "All" that isn't in the quick list stays visible here. */}
              {editor.categoryMode === 'manual' &&
              editor.category &&
              !editor.categoryOptions.quick.some((c) => c.id === editor.categoryId) ? (
                <CategoryChip category={editor.category} selected onPress={() => {}} />
              ) : null}
              <Chip
                label={editor.showAllCategories ? 'Fewer' : 'All categories'}
                onPress={editor.toggleAllCategories}
              />
            </ScrollView>
            {editor.showAllCategories ? (
              <View className="pt-2">
                <CategoryChipGroups
                  groups={editor.categoryOptions.groups}
                  selectedId={editor.categoryMode === 'manual' ? editor.categoryId : null}
                  onPick={editor.pickCategory}
                  isExpanded={editor.categoryExpanded.isExpanded}
                  onToggle={editor.categoryExpanded.toggle}
                />
              </View>
            ) : null}
          </Field>

          <Field label="Tags (optional)" error={errors.tags?.message}>
            <TagInput
              tags={editor.tags}
              query={editor.tagInput.query}
              onQueryChange={editor.tagInput.setQuery}
              onAdd={editor.tagInput.add}
              onRemove={editor.tagInput.remove}
              suggestions={editor.tagInput.suggestions}
            />
          </Field>

          {editor.canSplit ? (
            <SplitBillSection
              state={editor.splitState}
              onChange={editor.setSplitState}
              totalMinor={editor.parsedAmountMinor ?? 0n}
              asset={editor.asset}
              scale={editor.accountScale}
              contacts={editor.contacts}
              occurredAt={editor.occurredAt}
            />
          ) : null}

          {editor.canDisburse ? (
            <View className="gap-3">
              <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
                <View className="flex-1 flex-row items-center gap-2.5">
                  <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
                    <Icon name="hand-coins" size={17} className="text-link" />
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="text-sm font-semibold">Disburse part of this</Text>
                    <Text className="text-muted-foreground text-xs">
                      Logs only your share as income
                    </Text>
                  </View>
                </View>
                <Switch
                  checked={editor.disburseEnabled}
                  onCheckedChange={editor.setDisburseEnabled}
                  aria-label="Disburse part of this"
                />
              </View>

              {editor.disburseEnabled ? (
                <View className="gap-3">
                  <DisbursementEditor
                    asset={editor.asset}
                    scale={editor.accountScale}
                    totalMinor={editor.parsedAmountMinor ?? 0n}
                    contacts={editor.contacts}
                    mode={editor.disburseMode}
                    onModeChange={editor.setDisburseMode}
                    lumpAmount={editor.disburseLumpAmount}
                    onLumpAmountChange={editor.setDisburseLumpAmount}
                    lumpName={editor.disburseLumpName}
                    onLumpNameChange={editor.setDisburseLumpName}
                    items={editor.disburseItems}
                    onItemsChange={editor.setDisburseItems}
                  />
                  <View className="flex-row gap-2">
                    <Chip
                      label="Pay later"
                      selected={!editor.disbursePayNow}
                      onPress={() => editor.setDisbursePayNow(false)}
                    />
                    <Chip
                      label="Already paid now"
                      selected={editor.disbursePayNow}
                      onPress={() => editor.setDisbursePayNow(true)}
                    />
                  </View>
                  {editor.disbursePayNow ? (
                    <Field label="Paid from account">
                      <AccountChips
                        accounts={editor.accountOptions.filter((a) => a.asset === editor.asset)}
                        selectedId={editor.disbursePayAccountId || editor.accountId}
                        selectedAsset={editor.asset}
                        onPick={(id) => editor.setDisbursePayAccountId(id)}
                      />
                    </Field>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {editor.canRepeat ? (
            <View className="bg-card border-border gap-3.5 rounded-lg border p-4">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 flex-row items-center gap-2.5">
                  <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
                    <Icon name="repeat" size={17} className="text-link" />
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="text-sm font-semibold">Repeat this transaction</Text>
                    <Text className="text-muted-foreground text-xs">
                      Logs today &amp; schedules future cycles
                    </Text>
                  </View>
                </View>
                <Switch
                  checked={editor.repeatEnabled}
                  onCheckedChange={editor.setRepeatEnabled}
                  aria-label="Repeat this transaction"
                />
              </View>

              {editor.repeatEnabled ? (
                <View className="border-border gap-3 border-t pt-3">
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerClassName="gap-2"
                  >
                    {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((freq) => (
                      <Chip
                        key={freq}
                        label={RECURRING_FREQ_LABELS[freq]}
                        selected={editor.repeatFreq === freq}
                        onPress={() => editor.setRepeatFreq(freq)}
                      />
                    ))}
                  </ScrollView>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerClassName="gap-2"
                  >
                    <Chip
                      label="Remind & confirm"
                      selected={editor.repeatMode === 'confirm'}
                      onPress={() => editor.setRepeatMode('confirm')}
                    />
                    <Chip
                      label="Auto-post"
                      selected={editor.repeatMode === 'auto'}
                      onPress={() => editor.setRepeatMode('auto')}
                    />
                  </ScrollView>
                </View>
              ) : null}
            </View>
          ) : null}

          {editor.canDelete ? (
            <Button variant="ghost" onPress={editor.remove} disabled={editor.isDeleting}>
              <Text className="text-destructive">Delete transaction</Text>
            </Button>
          ) : null}
        </>
      )}
    </Screen>
  )
}
