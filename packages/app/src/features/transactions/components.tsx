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
  ACCOUNT_GROUP_META,
  ACTIVITY_KIND_LABELS,
  ACTIVITY_KINDS,
  displayAssetCode,
  isPortfolioAccount,
  RECURRING_FREQ_LABELS,
  type AccountType,
  type ActivityKind,
} from '@spendy/core'
import { useEffect, useState, type ReactNode } from 'react'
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
 * - Types with 2+ accounts (e.g. Bank accounts, Virtual cards) collapse under a non-selectable
 *   parent chip that expands their sub-accounts below.
 * - Portfolio accounts (crypto exchanges, stock brokers) expand their coins/holdings below.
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
  const byType = new Map<AccountType, Account[]>()
  const typeOrder: AccountType[] = []
  for (const a of accounts) {
    let bucket = byType.get(a.type)
    if (!bucket) {
      bucket = []
      byType.set(a.type, bucket)
      typeOrder.push(a.type)
    }
    bucket.push(a)
  }

  const [expandedGroupType, setExpandedGroupType] = useState<AccountType | null>(() => {
    const selected = accounts.find((a) => a.id === selectedId)
    if (!selected) return null
    const count = byType.get(selected.type)?.length ?? 0
    return !isPortfolioAccount(selected.type) || count > 1 ? selected.type : null
  })
  const [expandedParentId, setExpandedParentId] = useState<string | null>(() => {
    const selected = accounts.find((a) => a.id === selectedId)
    return selected && isPortfolioAccount(selected.type) ? selected.id : null
  })

  useEffect(() => {
    if (!selectedId) return
    const selected = accounts.find((a) => a.id === selectedId)
    if (!selected) return
    const groupSize = accounts.filter((a) => a.type === selected.type).length
    if (!isPortfolioAccount(selected.type) || groupSize > 1) {
      setExpandedGroupType(selected.type)
    }
    if (isPortfolioAccount(selected.type)) {
      setExpandedParentId(selected.id)
    }
  }, [accounts, selectedId])

  if (accounts.length === 0 && !leading) {
    return <Text className="text-muted-foreground">Add an account on the Money tab first.</Text>
  }

  const expandedGroupAccounts =
    expandedGroupType &&
    (!isPortfolioAccount(expandedGroupType) || (byType.get(expandedGroupType)?.length ?? 0) > 1)
      ? (byType.get(expandedGroupType) ?? null)
      : null

  const expandedAccount = expandedParentId
    ? accounts.find((a) => a.id === expandedParentId && isPortfolioAccount(a.type))
    : undefined

  const sortedHoldings = expandedAccount
    ? [...expandedAccount.holdings].sort((a, b) => {
        const aNonZero = a.balance !== 0n ? 0 : 1
        const bNonZero = b.balance !== 0n ? 0 : 1
        if (aNonZero !== bNonZero) return aNonZero - bNonZero
        if (a.asset === expandedAccount.asset) return -1
        if (b.asset === expandedAccount.asset) return 1
        return a.asset.localeCompare(b.asset)
      })
    : []

  const renderSingleOrPortfolioChip = (account: Account, inGroup = false) => {
    const isPortfolio = isPortfolioAccount(account.type)
    if (!isPortfolio) {
      return (
        <Chip
          key={account.id}
          label={account.name}
          selected={account.id === selectedId}
          onPress={() => {
            if (!inGroup) setExpandedGroupType(null)
            setExpandedParentId(null)
            onPick(account.id, account.asset)
          }}
          leading={
            <AccountMark
              icon={account.icon}
              color={account.color}
              className="h-6 w-6 rounded-full"
            />
          }
        />
      )
    }

    const hasSelectedChild = account.id === selectedId && Boolean(selectedAsset)
    const isExpanded = expandedAccount?.id === account.id
    const baseLabel = hasSelectedChild
      ? `${account.name} · ${displayAssetCode(selectedAsset!)}`
      : account.name
    const label = `${baseLabel} ${isExpanded ? '▾' : '▸'}`

    return (
      <Chip
        key={account.id}
        label={label}
        selected={hasSelectedChild}
        onPress={() => {
          if (!inGroup) setExpandedGroupType(null)
          setExpandedParentId((prev) =>
            prev === account.id && !hasSelectedChild ? null : account.id,
          )
        }}
        leading={
          <AccountMark
            icon={account.icon}
            color={account.color}
            className="h-6 w-6 rounded-full"
          />
        }
      />
    )
  }

  return (
    <View className="gap-2">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-2"
      >
        {leading}
        {typeOrder.map((type) => {
          const groupAccounts = byType.get(type)!
          if (groupAccounts.length === 1 && isPortfolioAccount(type)) {
            return renderSingleOrPortfolioChip(groupAccounts[0]!)
          }

          const meta = ACCOUNT_GROUP_META[type]
          const selectedChild = groupAccounts.find((a) => a.id === selectedId)
          const hasSelectedChild = Boolean(
            selectedChild && (!isPortfolioAccount(selectedChild.type) || Boolean(selectedAsset)),
          )
          const isExpanded = expandedGroupType === type
          const baseLabel = hasSelectedChild
            ? isPortfolioAccount(selectedChild!.type) && selectedAsset
              ? `${meta.label} · ${selectedChild!.name} · ${displayAssetCode(selectedAsset)}`
              : `${meta.label} · ${selectedChild!.name}`
            : meta.label

          return (
            <Chip
              key={`group-${type}`}
              label={`${baseLabel} ${isExpanded ? '▾' : '▸'}`}
              selected={hasSelectedChild}
              onPress={() => {
                setExpandedParentId(null)
                setExpandedGroupType((prev) =>
                  prev === type && !hasSelectedChild ? null : type,
                )
              }}
              leading={
                <AccountMark icon={meta.icon} color={meta.color} className="h-6 w-6 rounded-full" />
              }
            />
          )
        })}
      </ScrollView>

      {expandedGroupAccounts && expandedGroupType ? (
        <View className="bg-secondary/50 border-border gap-2 rounded-lg border p-2.5">
          <Text className="text-muted-foreground text-xs font-medium">
            {ACCOUNT_GROUP_META[expandedGroupType].label}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            {expandedGroupAccounts.map((acct) => renderSingleOrPortfolioChip(acct, true))}
          </ScrollView>
        </View>
      ) : null}

      {expandedAccount ? (
        <View className="bg-secondary/50 border-border gap-2 rounded-lg border p-2.5">
          <Text className="text-muted-foreground text-xs font-medium">
            {expandedAccount.type === 'crypto_exchange'
              ? `Coins in ${expandedAccount.name}`
              : `Holdings in ${expandedAccount.name}`}
          </Text>
          {sortedHoldings.length === 0 ? (
            <Text className="text-muted-foreground text-xs">
              No holdings yet in this account.
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              {sortedHoldings.map((h) => {
                const isSelected = selectedId === expandedAccount.id && selectedAsset === h.asset
                return (
                  <Chip
                    key={h.asset}
                    label={displayAssetCode(h.asset)}
                    selected={isSelected}
                    onPress={() => onPick(expandedAccount.id, h.asset)}
                  />
                )
              })}
            </ScrollView>
          )}
        </View>
      ) : null}
    </View>
  )
}

/** Quick add (F8) and edit (F9) form body; all state comes from useTransactionEditor. */
export function TransactionForm({
  title,
  headerAction,
  onBack,
  onTransfer,
  editor,
}: {
  title: string
  headerAction?: ReactNode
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

          <Field label="Account" error={errors.accountId?.message}>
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
