import {
  AccountMark,
  AmountKeypad,
  Avatar,
  Button,
  Chip,
  ConfirmDialog,
  Field,
  Icon,
  PressableScale,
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
  dayKey,
  displayAssetCode,
  formatDayHeading,
  formatMoney,
  initials,
  isPortfolioAccount,
  proRataReceiptSplit,
  RECURRING_FREQ_LABELS,
  type ActivityKind,
} from '@spendy/core'
import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { FxRatePill } from '../../components/fx-rate-pill'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { CategoryChip, CategoryChipGroups } from '../categories/components'
import { ContactPickerSheet, SelectableContactRow } from '../contacts/components'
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
  const [contactPickerOpen, setContactPickerOpen] = useState(false)

  const quickFillRemaining =
    editor.subType === 'repay_loan' || editor.subType === 'loan_repaid'
      ? editor.selectedRepayRemainingInAccountAsset
      : editor.subType === 'disburse'
        ? (editor.selectedDisburseItem?.remainingAmount ??
          editor.selectedReceivable?.remainingToDisburse ??
          0n)
        : editor.subType === 'receivable_receipt'
          ? (editor.selectedReceivable?.remainingToReceive ?? 0n)
          : 0n

  const receiptSplitPreview =
    editor.subType === 'receivable_receipt' &&
    editor.selectedReceivable &&
    editor.parsedAmountMinor &&
    editor.parsedAmountMinor > 0n
      ? proRataReceiptSplit({
          receiptAmount: editor.parsedAmountMinor,
          expectedAmount: editor.selectedReceivable.expectedAmount,
          plannedDisbursement: editor.selectedReceivable.plannedDisbursement,
          alreadyReceived: editor.selectedReceivable.receivedGross,
          alreadyHeld: editor.selectedReceivable.heldTotal,
        })
      : null

  return (
    <>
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

            {editor.canSwitchSubType ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerClassName="gap-2"
              >
                {editor.subTypeOptions.map((opt) => (
                  <Chip
                    key={opt.value}
                    label={opt.label}
                    selected={editor.subType === opt.value}
                    onPress={() => editor.setSubType(opt.value)}
                  />
                ))}
              </ScrollView>
            ) : null}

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

            {quickFillRemaining > 0n ? (
              <View className="flex-row flex-wrap justify-center gap-2">
                {(
                  [
                    { label: '25%', amount: quickFillRemaining / 4n },
                    { label: '50%', amount: quickFillRemaining / 2n },
                    { label: 'Full', amount: quickFillRemaining },
                  ] as const
                )
                  .filter((p) => p.amount > 0n)
                  .map((preset) => (
                    <Chip
                      key={preset.label}
                      label={preset.label}
                      onPress={() => editor.fillAmountMinor(preset.amount)}
                    />
                  ))}
              </View>
            ) : null}

            <FormInput
              control={editor.form.control}
              name="note"
              label={editor.isRegular ? 'Note' : 'Note (optional)'}
              placeholder={editor.isRegular ? 'e.g. Lunch at Sultan’s Dine' : 'Optional note'}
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

            {!editor.isRegular ? (
              <>
                {editor.subType === 'lend' || editor.subType === 'borrow' ? (
                  <View className="gap-4">
                    <Field label={editor.subType === 'lend' ? 'Lent to' : 'Borrowed from'}>
                      <PressableScale
                        onPress={() => setContactPickerOpen(true)}
                        className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
                      >
                        {editor.selectedContact ? (
                          <>
                            <Avatar initials={initials(editor.selectedContact.name)} />
                            <View className="min-w-0 flex-1">
                              <Text className="font-medium" numberOfLines={1}>
                                {editor.selectedContact.name}
                              </Text>
                              {editor.selectedContact.phone ? (
                                <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                                  {editor.selectedContact.phone}
                                </Text>
                              ) : null}
                            </View>
                          </>
                        ) : (
                          <>
                            <View className="bg-card h-10 w-10 items-center justify-center rounded-full">
                              <Icon name="user-plus" size={18} className="text-muted-foreground" />
                            </View>
                            <Text className="text-muted-foreground flex-1">
                              Pick or add a person
                            </Text>
                          </>
                        )}
                        <Icon name="chevron-right" size={18} className="text-muted-foreground" />
                      </PressableScale>
                    </Field>

                    <DateTimeField
                      label="Due date (optional)"
                      mode="date"
                      value={editor.loanDueAt ?? new Date()}
                      displayValue={
                        editor.loanDueAt
                          ? formatDayHeading(dayKey(editor.loanDueAt))
                          : 'No due date'
                      }
                      onChange={editor.setLoanDueAt}
                    />
                    {editor.loanDueAt ? (
                      <Button variant="ghost" size="sm" onPress={() => editor.setLoanDueAt(null)}>
                        <Text className="text-muted-foreground text-xs">Clear due date</Text>
                      </Button>
                    ) : null}
                  </View>
                ) : null}

                {editor.subType === 'repay_loan' || editor.subType === 'loan_repaid' ? (
                  <Field
                    label={
                      editor.subType === 'repay_loan' ? 'Person you owe' : 'Person who owes you'
                    }
                  >
                    {editor.matchingLoanContacts.length === 0 ? (
                      <Text className="text-muted-foreground text-sm">No open loans found.</Text>
                    ) : (
                      <View className="gap-2">
                        {editor.matchingLoanContacts.map((group) => (
                          <SelectableContactRow
                            key={group.key}
                            name={group.contactName}
                            subtitle={group.displaySubtitle}
                            amountLabel={group.displayAmountLabel}
                            amountTone={group.direction === 'lent' ? 'income' : 'expense'}
                            badge={group.direction}
                            selected={editor.selectedRepayGroupKey === group.key}
                            onPress={() => editor.setSelectedRepayGroupKey(group.key)}
                          />
                        ))}
                        {editor.isCrossCurrencyLoan && editor.selectedRepayContact ? (
                          <View className="gap-2 pt-1">
                            {editor.loanFx ? <FxRatePill fx={editor.loanFx} /> : null}
                            {editor.crossCurrencyLoanCreditLabel ? (
                              <Text className="text-muted-foreground text-center text-xs">
                                Credits {editor.crossCurrencyLoanCreditLabel} toward{' '}
                                {editor.selectedRepayContact.contactName}’s{' '}
                                {displayAssetCode(editor.selectedRepayContact.asset)} loan
                              </Text>
                            ) : null}
                          </View>
                        ) : editor.selectedRepayContact &&
                          editor.selectedRepayContact.openCount > 1 ? (
                          <Text className="text-muted-foreground text-xs">
                            Applies oldest-first across {editor.selectedRepayContact.openCount} open
                            loans
                          </Text>
                        ) : null}
                      </View>
                    )}
                  </Field>
                ) : null}

                {editor.subType === 'disburse' ? (
                  <View className="gap-4">
                    <Field label={`Receivable to disburse (${displayAssetCode(editor.asset)})`}>
                      {editor.matchingReceivables.length === 0 ? (
                        <Text className="text-muted-foreground text-sm">
                          No {displayAssetCode(editor.asset)} receivables with remaining
                          disbursements.
                        </Text>
                      ) : (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          keyboardShouldPersistTaps="handled"
                          contentContainerClassName="gap-2"
                        >
                          {editor.matchingReceivables.map((rec) => (
                            <Chip
                              key={rec.id}
                              label={`${rec.title} · ${rec.remainingToDisburseLabel}`}
                              selected={editor.selectedReceivableId === rec.id}
                              onPress={() => editor.setSelectedReceivableId(rec.id)}
                            />
                          ))}
                        </ScrollView>
                      )}
                    </Field>

                    {editor.selectedReceivable && editor.matchingDisburseItems.length > 0 ? (
                      <Field label="Recipient / item (optional)">
                        <View className="gap-2">
                          <SelectableContactRow
                            name="Lump sum / general"
                            leadingIcon="hand-coins"
                            selected={!editor.selectedDisbursementItemId}
                            onPress={() => editor.setSelectedDisbursementItemId('')}
                          />
                          {editor.matchingDisburseItems.map((it) => (
                            <SelectableContactRow
                              key={it.id}
                              name={it.recipientName}
                              amountLabel={it.remainingLabel}
                              selected={editor.selectedDisbursementItemId === it.id}
                              onPress={() => editor.setSelectedDisbursementItemId(it.id)}
                            />
                          ))}
                        </View>
                      </Field>
                    ) : null}
                  </View>
                ) : null}

                {editor.subType === 'receivable_receipt' ? (
                  <View className="gap-2">
                    <Field label={`Pending receivable (${displayAssetCode(editor.asset)})`}>
                      {editor.matchingReceivables.length === 0 ? (
                        <Text className="text-muted-foreground text-sm">
                          No pending {displayAssetCode(editor.asset)} receivables found.
                        </Text>
                      ) : (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          keyboardShouldPersistTaps="handled"
                          contentContainerClassName="gap-2"
                        >
                          {editor.matchingReceivables.map((rec) => (
                            <Chip
                              key={rec.id}
                              label={`${rec.title} · ${rec.remainingToReceiveLabel}`}
                              selected={editor.selectedReceivableId === rec.id}
                              onPress={() => editor.setSelectedReceivableId(rec.id)}
                            />
                          ))}
                        </ScrollView>
                      )}
                    </Field>
                    {receiptSplitPreview && receiptSplitPreview.holdPart > 0n ? (
                      <Text className="text-muted-foreground text-xs">
                        Net income:{' '}
                        {formatMoney(
                          receiptSplitPreview.incomePart,
                          editor.asset,
                          editor.accountScale,
                        )}{' '}
                        · Held to disburse:{' '}
                        {formatMoney(
                          receiptSplitPreview.holdPart,
                          editor.asset,
                          editor.accountScale,
                        )}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : (
              <>
                {editor.matchingRecurring.length > 0 ? (
                  <Field
                    label="Link recurring bill (optional)"
                    hint={
                      editor.linkedRecurringRuleId
                        ? 'Logs under this recurring rule and advances its next due date.'
                        : undefined
                    }
                  >
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerClassName="gap-2"
                    >
                      <Chip
                        label="None"
                        selected={!editor.linkedRecurringRuleId}
                        onPress={() => editor.setLinkedRecurringRuleId('')}
                      />
                      {editor.matchingRecurring.map((rule) => (
                        <Chip
                          key={rule.id}
                          label={`${rule.note} · ${rule.amountLabel}`}
                          selected={editor.linkedRecurringRuleId === rule.id}
                          onPress={() => editor.setLinkedRecurringRuleId(rule.id)}
                          leading={
                            <Icon
                              name="repeat"
                              size={14}
                              className={
                                editor.linkedRecurringRuleId === rule.id
                                  ? 'text-primary-foreground'
                                  : 'text-muted-foreground'
                              }
                            />
                          }
                        />
                      ))}
                    </ScrollView>
                  </Field>
                ) : null}

                {!editor.linkedRecurringRuleId ? (
                  <>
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
                            selected={
                              editor.categoryMode === 'manual' && category.id === editor.categoryId
                            }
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
                  </>
                ) : null}
              </>
            )}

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

      <ContactPickerSheet
        open={contactPickerOpen}
        onClose={() => setContactPickerOpen(false)}
        contacts={editor.contacts}
        mode="single"
        title={editor.subType === 'lend' ? 'Lent to' : 'Borrowed from'}
        selectedId={editor.selectedContactId}
        onPick={(c) => editor.setSelectedContactId(c.id)}
      />

      <ConfirmDialog
        open={Boolean(editor.pendingClose)}
        title="Close this loan?"
        message={
          editor.pendingClose
            ? `This leaves ${editor.pendingClose.shortfallLabel} remaining. Close the loan and mark ${editor.pendingClose.shortfallLabel} as Loan Expense, or keep it open as a partial payment?`
            : undefined
        }
        confirmLabel="Close loan"
        cancelLabel="Keep open"
        loading={editor.isSubmitting}
        onConfirm={() => editor.confirmPendingClose(true)}
        onCancel={() => editor.confirmPendingClose(false)}
      />
    </>
  )
}
