import { initials, type LoanCurrency, type LoanDirection, type LoanDueState } from '@spendy/core'
import {
  Avatar,
  BottomSheet,
  Button,
  Chip,
  cn,
  Field,
  Icon,
  PressableScale,
  SearchInput,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Controller } from 'react-hook-form'
import { ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { FxRatePill } from '../../components/fx-rate-pill'
import type { Contact, LoanRepayment } from '../../data/ledger'
import { useHaptics } from '../../provider/services'
import { FormError } from '../auth/components'
import { ContactEditorSheet } from '../contacts/components'
import { AccountChips } from '../transactions/components'
import { useContactRepaymentEditor, useRepaymentEditor } from './form-hooks'
import type { LoanView } from './hooks'

export function LoanSummaryStrip({
  receivablesLabel,
  payablesLabel,
}: {
  receivablesLabel: string
  payablesLabel: string
}) {
  return (
    <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
      <View className="gap-0.5">
        <Text className="text-muted-foreground text-xs">Owed to you</Text>
        <Text className="text-income text-2xl font-bold tabular-nums">{receivablesLabel}</Text>
      </View>
      <View className="items-end gap-0.5">
        <Text className="text-muted-foreground text-xs">You owe</Text>
        <Text className="text-expense text-2xl font-bold tabular-nums">{payablesLabel}</Text>
      </View>
    </View>
  )
}

/** Tactile due-date badge: highlights overdue and due-soon loans clearly (F29). */
export function DueBadge({ state, label }: { state: LoanDueState; label: string | null }) {
  if (!label) return null
  const urgent = state === 'overdue' || state === 'due_today'
  const soon = state === 'due_soon'
  return (
    <View
      className={cn(
        'flex-row items-center gap-1 self-start rounded-full px-2.5 py-1',
        urgent ? 'bg-destructive/15' : soon ? 'bg-primary/15' : 'bg-secondary',
      )}
    >
      <Icon
        name={urgent ? 'alert-circle' : 'clock'}
        size={12}
        className={urgent ? 'text-destructive' : soon ? 'text-link' : 'text-muted-foreground'}
      />
      <Text
        className={cn(
          'text-xs font-medium',
          urgent ? 'text-destructive' : soon ? 'text-link' : 'text-muted-foreground',
        )}
      >
        {label}
      </Text>
    </View>
  )
}

/** Individual loan card with direction cue, progress bar, remaining amount and due pill. */
export function LoanCard({
  loan,
  hideContact = false,
  onPress,
}: {
  loan: LoanView
  hideContact?: boolean
  onPress: () => void
}) {
  const isLent = loan.direction === 'lent'
  const isSettled = loan.status === 'settled'
  const isPartial = loan.status === 'partial'
  const pct = Math.round(loan.progress * 100)
  const subtitle = loan.note || loan.openedLabel
  const hasBadges = Boolean((loan.dueLabel && !isSettled) || isSettled || loan.overpaidLabel)

  return (
    <PressableScale
      onPress={onPress}
      className={cn('bg-card border-border gap-3 rounded-xl border p-4', isSettled && 'opacity-75')}
    >
      <View className="flex-row items-center gap-3">
        {hideContact ? (
          <View
            className={cn(
              'h-11 w-11 items-center justify-center rounded-md',
              isSettled ? 'bg-secondary' : isLent ? 'bg-primary/15' : 'bg-destructive/15',
            )}
          >
            <Icon
              name={isSettled ? 'check-circle-2' : isLent ? 'arrow-up-right' : 'arrow-down-left'}
              size={20}
              className={
                isSettled ? 'text-muted-foreground' : isLent ? 'text-link' : 'text-expense'
              }
            />
          </View>
        ) : (
          <View className="relative">
            <Avatar initials={initials(loan.contactName)} />
            <View
              className={cn(
                'border-card absolute -bottom-0.5 -right-0.5 h-4 w-4 items-center justify-center rounded-full border',
                isSettled ? 'bg-secondary' : isLent ? 'bg-primary' : 'bg-expense',
              )}
            >
              <Icon
                name={isSettled ? 'check' : isLent ? 'arrow-up-right' : 'arrow-down-left'}
                size={10}
                className={isSettled ? 'text-muted-foreground' : 'text-primary-foreground'}
              />
            </View>
          </View>
        )}

        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-base font-semibold" numberOfLines={1}>
              {hideContact ? (isLent ? 'Lent' : 'Borrowed') : loan.contactName}
            </Text>
            {loan.splitExpenseId ? (
              <View className="bg-primary/15 rounded px-1.5 py-0.5">
                <Text className="text-link text-[10px] font-semibold">Split</Text>
              </View>
            ) : null}
            {loan.asset !== 'BDT' ? (
              <View className="bg-secondary rounded px-1.5 py-0.5">
                <Text className="text-muted-foreground text-[10px] font-semibold">
                  {loan.asset}
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-muted-foreground text-xs" numberOfLines={1}>
            {subtitle}
          </Text>
        </View>

        <View className="shrink-0 items-end gap-0.5">
          <Text
            className={cn(
              'text-base font-bold tabular-nums',
              isSettled ? 'text-muted-foreground' : isLent ? 'text-income' : 'text-expense',
            )}
            numberOfLines={1}
          >
            {isSettled ? loan.principalLabel : loan.remainingLabel}
          </Text>
          {!isSettled && loan.remainingBaseLabel ? (
            <Text className="text-muted-foreground text-[11px] tabular-nums">
              {loan.remainingBaseLabel}
            </Text>
          ) : isPartial ? (
            <Text className="text-muted-foreground text-[11px] tabular-nums">
              of {loan.principalLabel}
            </Text>
          ) : null}
        </View>
      </View>

      {isPartial ? (
        <View className="bg-secondary h-1.5 overflow-hidden rounded-full">
          <View
            className={cn('h-full rounded-full', isLent ? 'bg-primary' : 'bg-expense')}
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </View>
      ) : null}

      {hasBadges ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {loan.dueLabel && !isSettled ? (
            <DueBadge state={loan.dueState} label={loan.dueLabel} />
          ) : null}
          {loan.overpaidLabel ? (
            <View className="bg-primary/15 rounded-full px-2.5 py-1">
              <Text className="text-link text-xs font-medium tabular-nums">
                Overpaid {loan.overpaidLabel}
              </Text>
            </View>
          ) : null}
          {isSettled ? (
            <View className="bg-secondary flex-row items-center gap-1 rounded-full px-2.5 py-1">
              <Icon name="check-circle-2" size={12} className="text-link" />
              <Text className="text-link text-xs font-medium">Settled</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  )
}

/** Searchable contact picker with inline "+ Add new contact" creation (F27, F28). */
export function ContactPickerSheet({
  open,
  contacts,
  selectedId,
  onPick,
  onClose,
}: {
  open: boolean
  contacts: Contact[]
  selectedId: string
  onPick: (id: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const haptics = useHaptics()

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return contacts
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [contacts, query])

  return (
    <>
      <BottomSheet open={open && !createOpen} onClose={onClose} label="Pick a contact">
        <View className="gap-4">
          <View className="flex-row items-center justify-between">
            <Text role="heading" className="text-xl font-semibold tracking-tight">
              Choose person
            </Text>
            <Button
              size="sm"
              variant="secondary"
              className="gap-1.5"
              onPress={() => setCreateOpen(true)}
            >
              <Icon name="plus" size={16} className="text-foreground" />
              <Text>New</Text>
            </Button>
          </View>

          {contacts.length > 0 ? (
            <SearchInput value={query} onChangeText={setQuery} placeholder="Search contacts" />
          ) : null}

          {filtered.length === 0 ? (
            <View className="items-center gap-3 py-6">
              <Text className="text-muted-foreground text-center text-sm">
                {query.trim()
                  ? 'No contact matches that search.'
                  : 'Add a person first to record a loan.'}
              </Text>
              <Button className="gap-2" onPress={() => setCreateOpen(true)}>
                <Icon name="user-plus" size={18} className="text-primary-foreground" />
                <Text>Add new contact</Text>
              </Button>
            </View>
          ) : (
            <ScrollView
              className="max-h-72"
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              {filtered.map((contact) => {
                const active = contact.id === selectedId
                return (
                  <PressableScale
                    key={contact.id}
                    onPress={() => {
                      haptics.tap()
                      onPick(contact.id)
                      onClose()
                    }}
                    className={cn(
                      'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                      active && 'border-primary border',
                    )}
                  >
                    <Avatar initials={initials(contact.name)} />
                    <View className="min-w-0 flex-1">
                      <Text className="font-medium" numberOfLines={1}>
                        {contact.name}
                      </Text>
                      {contact.phone ? (
                        <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                          {contact.phone}
                        </Text>
                      ) : null}
                    </View>
                    {active ? <Icon name="check" size={18} className="text-link" /> : null}
                  </PressableScale>
                )
              })}
            </ScrollView>
          )}
        </View>
      </BottomSheet>

      <ContactEditorSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(newId) => {
          onPick(newId)
          onClose()
        }}
      />
    </>
  )
}

/** Bottom sheet to record or edit a repayment, with 25% / 50% / Full quick-fill chips (F29). */
export function RepaymentSheet({
  open,
  loan,
  repayment,
  prefillAmount,
  onClose,
  onDelete,
}: {
  open: boolean
  loan: LoanView
  repayment?: LoanRepayment | null
  prefillAmount?: bigint | null
  onClose: () => void
  onDelete?: (id: string) => void
}) {
  const haptics = useHaptics()
  const editor = useRepaymentEditor({
    loan,
    repayment,
    prefillAmount,
    onSaved: onClose,
  })

  useEffect(() => {
    if (open) editor.resetFor(repayment, prefillAmount)
  }, [open, repayment?.id, prefillAmount])

  const isEdit = Boolean(repayment)
  const { errors } = editor.form.formState

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label={isEdit ? 'Edit repayment' : 'Record repayment'}
    >
      <View className="gap-5">
        <View className="gap-1">
          <Text role="heading" className="text-xl font-semibold tracking-tight">
            {isEdit ? 'Edit repayment' : 'Record repayment'}
          </Text>
          <Text className="text-muted-foreground text-sm">
            {loan.direction === 'lent'
              ? `Money received back from ${loan.contactName} (increases account)`
              : `Money paid back to ${loan.contactName} (decreases account)`}
          </Text>
        </View>

        <View className="gap-3">
          <FormInput
            control={editor.form.control}
            name="amount"
            label={`Amount (${loan.asset})`}
            placeholder="0"
            keyboardType="decimal-pad"
            autoFocus={!prefillAmount}
          />
          <FxRatePill fx={editor.fx} amountMinor={editor.parsedAmount} scale={loan.scale} />
          {editor.presets.length > 0 ? (
            <View className="flex-row flex-wrap gap-2">
              {editor.presets.map((preset) => (
                <Chip
                  key={preset.label}
                  label={preset.label === 'Full' ? `Full (${loan.remainingLabel})` : preset.label}
                  onPress={() => {
                    haptics.tap()
                    editor.form.setValue('amount', preset.input, { shouldValidate: true })
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>

        <Field
          label={loan.direction === 'lent' ? 'Deposit into' : 'Pay from'}
          error={errors.accountId?.message}
        >
          {editor.accounts.length === 0 ? (
            <Text className="text-destructive text-sm">
              No active {loan.asset} account available.
            </Text>
          ) : (
            <Controller
              control={editor.form.control}
              name="accountId"
              render={({ field }) => (
                <AccountChips
                  accounts={editor.accounts}
                  selectedId={field.value}
                  onPick={(id) => {
                    haptics.tap()
                    field.onChange(id)
                  }}
                />
              )}
            />
          )}
        </Field>

        {editor.canHaveFee ? (
          <FormInput
            control={editor.form.control}
            name="fee"
            label={`Transaction fee (${loan.asset})`}
            hint="Deducted from this account under Fees & Charges."
            placeholder="0"
            keyboardType="decimal-pad"
          />
        ) : null}

        <Controller
          control={editor.form.control}
          name="occurredAt"
          render={({ field }) => (
            <DateTimeField
              label="Date & time"
              mode="datetime"
              value={field.value}
              displayValue={editor.dateDisplay}
              maximumDate={new Date()}
              onChange={field.onChange}
              error={errors.occurredAt?.message}
            />
          )}
        />

        <FormInput
          control={editor.form.control}
          name="note"
          label="Note (optional)"
          placeholder="e.g. Sent via bKash"
        />

        <FormError message={editor.error} />

        <View className="flex-row gap-3">
          {isEdit && repayment && onDelete ? (
            <Button
              variant="secondary"
              className="gap-1.5"
              onPress={() => {
                onClose()
                onDelete(repayment.id)
              }}
            >
              <Icon name="trash" size={18} className="text-destructive" />
              <Text className="text-destructive">Delete</Text>
            </Button>
          ) : null}
          <Button
            size="lg"
            className="flex-1"
            disabled={editor.accounts.length === 0}
            loading={editor.isSubmitting}
            onPress={editor.submit}
          >
            <Text>{isEdit ? 'Save changes' : 'Save repayment'}</Text>
          </Button>
        </View>
      </View>
    </BottomSheet>
  )
}

const CONTACT_DIRECTION_OPTIONS: { value: LoanDirection; label: string }[] = [
  { value: 'lent', label: 'Receive payment' },
  { value: 'borrowed', label: 'Pay back' },
]

/** Bottom sheet to record a partial or full FIFO payment across a person's open loans (F27, F29). */
export function ContactRepaymentSheet({
  open,
  contactName,
  openLoans,
  netBase,
  onClose,
}: {
  open: boolean
  contactName: string
  openLoans: LoanView[]
  netBase: bigint
  onClose: () => void
}) {
  const haptics = useHaptics()
  const editor = useContactRepaymentEditor({
    openLoans,
    netBase,
    onSaved: onClose,
  })

  useEffect(() => {
    if (open) editor.resetFor()
  }, [open])

  const { errors } = editor.form.formState
  const currencyOptions: { value: LoanCurrency; label: string }[] = editor.availableAssets.map(
    (c) => ({ value: c, label: c === 'BDT' ? 'BDT (৳)' : 'USD ($)' }),
  )

  return (
    <BottomSheet open={open} onClose={onClose} label="Record payment">
      <View className="gap-5">
        <View className="gap-1">
          <Text role="heading" className="text-xl font-semibold tracking-tight">
            Record payment
          </Text>
          <Text className="text-muted-foreground text-sm">
            {editor.direction === 'lent'
              ? `Money received back from ${contactName} (increases account)`
              : `Money paid back to ${contactName} (decreases account)`}
          </Text>
        </View>

        {editor.hasLent && editor.hasBorrowed ? (
          <SegmentedControl<LoanDirection>
            label="Payment direction"
            options={CONTACT_DIRECTION_OPTIONS}
            value={editor.direction}
            onChange={(next) => {
              haptics.tap()
              editor.setDirection(next)
            }}
          />
        ) : null}

        {editor.availableAssets.length > 1 ? (
          <SegmentedControl<LoanCurrency>
            label="Currency"
            options={currencyOptions}
            value={editor.asset}
            onChange={(next) => {
              haptics.tap()
              editor.setAsset(next)
            }}
          />
        ) : null}

        <View className="gap-3">
          <FormInput
            control={editor.form.control}
            name="amount"
            label={`Amount (${editor.asset})`}
            placeholder="0"
            keyboardType="decimal-pad"
            autoFocus
          />
          <FxRatePill
            fx={editor.fx}
            amountMinor={editor.parsedAmount}
            scale={editor.bucketLoans[0]?.scale ?? 2}
          />
          {editor.presets.length > 0 ? (
            <View className="flex-row flex-wrap gap-2">
              {editor.presets.map((preset) => (
                <Chip
                  key={preset.label}
                  label={
                    preset.label === 'Full' ? `Full (${editor.totalRemainingLabel})` : preset.label
                  }
                  onPress={() => {
                    haptics.tap()
                    editor.form.setValue('amount', preset.input, { shouldValidate: true })
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>

        {editor.bucketLoans.length > 1 ? (
          <View className="bg-secondary gap-1.5 rounded-lg px-3.5 py-2.5">
            {editor.allocationViews.length === 0 ? (
              <Text className="text-muted-foreground text-xs">
                Applies oldest-first across {editor.bucketLoans.length} open loans (
                {editor.totalRemainingLabel} total).
              </Text>
            ) : (
              <>
                <Text className="text-muted-foreground text-xs font-medium">
                  {editor.settlesAll
                    ? `Settles all ${editor.bucketLoans.length} open loans`
                    : `Applies oldest-first (${editor.allocationViews.length} of ${editor.bucketLoans.length} loans)`}
                </Text>
                {editor.allocationViews.map((alloc) => (
                  <View key={alloc.loanId} className="flex-row items-center justify-between gap-2">
                    <Text className="min-w-0 flex-1 text-xs" numberOfLines={1}>
                      {alloc.loanLabel}
                    </Text>
                    <View className="shrink-0 flex-row items-center gap-1.5">
                      <Text className="text-xs font-semibold tabular-nums">
                        {alloc.amountLabel}
                      </Text>
                      <Text
                        className={cn(
                          'text-[11px] font-medium',
                          alloc.settles ? 'text-link' : 'text-muted-foreground',
                        )}
                      >
                        {alloc.settles ? 'Settled' : 'Partial'}
                      </Text>
                    </View>
                  </View>
                ))}
                {editor.overpayLabel ? (
                  <Text className="text-link text-[11px] font-medium">
                    Includes {editor.overpayLabel} overpayment on the newest loan
                  </Text>
                ) : null}
              </>
            )}
          </View>
        ) : null}

        <Field
          label={editor.direction === 'lent' ? 'Deposit into' : 'Pay from'}
          error={errors.accountId?.message}
        >
          {editor.accounts.length === 0 ? (
            <Text className="text-destructive text-sm">
              No active {editor.asset} account available.
            </Text>
          ) : (
            <Controller
              control={editor.form.control}
              name="accountId"
              render={({ field }) => (
                <AccountChips
                  accounts={editor.accounts}
                  selectedId={field.value}
                  onPick={(id) => {
                    haptics.tap()
                    field.onChange(id)
                  }}
                />
              )}
            />
          )}
        </Field>

        {editor.canHaveFee ? (
          <FormInput
            control={editor.form.control}
            name="fee"
            label={`Transaction fee (${editor.asset})`}
            hint="Deducted from this account under Fees & Charges."
            placeholder="0"
            keyboardType="decimal-pad"
          />
        ) : null}

        <Controller
          control={editor.form.control}
          name="occurredAt"
          render={({ field }) => (
            <DateTimeField
              label="Date & time"
              mode="datetime"
              value={field.value}
              displayValue={editor.dateDisplay}
              maximumDate={new Date()}
              onChange={field.onChange}
              error={errors.occurredAt?.message}
            />
          )}
        />

        <FormInput
          control={editor.form.control}
          name="note"
          label="Note (optional)"
          placeholder="e.g. Sent via bKash"
        />

        <FormError message={editor.error} />

        <Button
          size="lg"
          disabled={editor.accounts.length === 0 || editor.bucketLoans.length === 0}
          loading={editor.isSubmitting}
          onPress={editor.submit}
        >
          <Text>Save payment</Text>
        </Button>
      </View>
    </BottomSheet>
  )
}
