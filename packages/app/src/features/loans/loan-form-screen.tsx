import { initials, LOAN_CURRENCIES, type LoanCurrency, type LoanDirection } from '@spendy/core'
import {
  Avatar,
  Button,
  Chip,
  cn,
  Field,
  Icon,
  PressableScale,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useState } from 'react'
import { Controller } from 'react-hook-form'
import { View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { FxRatePill } from '../../components/fx-rate-pill'
import { useAppRouter, useRouteParam, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { AccountChips } from '../transactions/components'
import { ContactPickerSheet } from './components'
import { addDays, useLoanEditor } from './form-hooks'
import { useLoans, type LoanView } from './hooks'

const DIRECTION_OPTIONS: { value: LoanDirection; label: string }[] = [
  { value: 'lent', label: 'I lent' },
  { value: 'borrowed', label: 'I borrowed' },
]

const CURRENCY_OPTIONS: { value: LoanCurrency; label: string }[] = LOAN_CURRENCIES.map((c) => ({
  value: c,
  label: c === 'BDT' ? 'BDT (৳)' : 'USD ($)',
}))

function LoanFormBody({
  title,
  loan,
  initialDirection,
  initialContactId,
  backRoute,
  onSaved,
}: {
  title: string
  loan?: LoanView | null
  initialDirection?: LoanDirection
  initialContactId?: string
  backRoute: string
  onSaved: (loanId: string) => void
}) {
  const router = useAppRouter()
  const haptics = useHaptics()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [showDueDatePicker, setShowDueDatePicker] = useState(Boolean(loan?.dueAt))

  const editor = useLoanEditor({
    loan,
    initialDirection,
    initialContactId,
    onSaved,
  })

  const { errors } = editor.form.formState
  const direction = editor.form.watch('direction')
  const contactId = editor.form.watch('contactId')
  const dueAt = editor.form.watch('dueAt')
  const selectedContact = editor.contacts.find((c) => c.id === contactId) ?? null

  return (
    <Screen
      className="gap-5"
      footer={
        <View className="gap-3">
          <FormError message={editor.error} />
          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>{loan ? 'Save changes' : 'Save loan'}</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader title={title} onBack={() => router.back(backRoute)} />

      {editor.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          <View className="gap-2">
            <Controller
              control={editor.form.control}
              name="direction"
              render={({ field }) => (
                <SegmentedControl<LoanDirection>
                  label="Loan direction"
                  options={DIRECTION_OPTIONS}
                  value={field.value}
                  onChange={(next) => {
                    haptics.tap()
                    field.onChange(next)
                  }}
                />
              )}
            />
            <Text className="text-muted-foreground text-center text-xs">
              {editor.isNoAccount
                ? direction === 'lent'
                  ? 'No account balance change · Tracked as money owed to you'
                  : 'No account balance change · Tracked as money you owe'
                : direction === 'lent'
                  ? 'Decreases your account balance · Tracked as money owed to you'
                  : 'Increases your account balance · Tracked as money you owe'}
            </Text>
          </View>

          <FormInput
            control={editor.form.control}
            name="amount"
            label={`Amount (${editor.currencyCode})`}
            placeholder="0"
            keyboardType="decimal-pad"
            autoFocus={!loan}
          />
          {!editor.isNoAccount ? (
            <FxRatePill fx={editor.fx} amountMinor={editor.parsedAmount} scale={editor.scale} />
          ) : null}

          <Field
            label={direction === 'lent' ? 'Lent to' : 'Borrowed from'}
            error={errors.contactId?.message}
          >
            <PressableScale
              onPress={() => {
                haptics.tap()
                setPickerOpen(true)
              }}
              className={cn(
                'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                errors.contactId && 'border-destructive border',
              )}
            >
              {selectedContact ? (
                <>
                  <Avatar initials={initials(selectedContact.name)} />
                  <View className="min-w-0 flex-1">
                    <Text className="font-medium" numberOfLines={1}>
                      {selectedContact.name}
                    </Text>
                    {selectedContact.phone ? (
                      <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                        {selectedContact.phone}
                      </Text>
                    ) : null}
                  </View>
                </>
              ) : (
                <>
                  <View className="bg-card h-10 w-10 items-center justify-center rounded-full">
                    <Icon name="user-plus" size={18} className="text-muted-foreground" />
                  </View>
                  <Text className="text-muted-foreground flex-1">Pick or add a person</Text>
                </>
              )}
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </PressableScale>
          </Field>

          <Field
            label={direction === 'lent' ? 'From account' : 'Into account'}
            hint={
              editor.isNoAccount
                ? 'Already reflected in your balances — won’t change any account or appear in Activity.'
                : 'Choose None if this loan happened earlier and is already reflected in your balances.'
            }
            error={errors.accountId?.message}
          >
            <Controller
              control={editor.form.control}
              name="accountId"
              render={({ field }) => (
                <AccountChips
                  accounts={editor.accounts}
                  selectedId={field.value}
                  onPick={(id) => {
                    haptics.tap()
                    editor.pickAccount(id)
                  }}
                  leading={
                    <Chip
                      label="None"
                      selected={field.value === ''}
                      onPress={() => {
                        haptics.tap()
                        editor.pickAccount('')
                      }}
                    />
                  }
                />
              )}
            />
          </Field>

          {editor.isNoAccount ? (
            <Field label="Currency">
              <Controller
                control={editor.form.control}
                name="asset"
                render={({ field }) => (
                  <SegmentedControl<LoanCurrency>
                    label="Currency"
                    options={CURRENCY_OPTIONS}
                    value={field.value}
                    onChange={(next) => {
                      haptics.tap()
                      field.onChange(next)
                    }}
                  />
                )}
              />
            </Field>
          ) : null}

          {editor.canHaveFee ? (
            <FormInput
              control={editor.form.control}
              name="fee"
              label={`Transaction fee (${editor.currencyCode})`}
              hint="Deducted from this account under Fees & Charges; doesn’t change the loan principal."
              placeholder="0"
              keyboardType="decimal-pad"
            />
          ) : null}

          <Controller
            control={editor.form.control}
            name="openedAt"
            render={({ field }) => (
              <DateTimeField
                label="Date & time"
                mode="datetime"
                value={field.value}
                displayValue={editor.openedDisplay}
                maximumDate={new Date()}
                onChange={field.onChange}
                error={errors.openedAt?.message}
              />
            )}
          />

          <Field label="Due date (optional)">
            <View className="gap-3">
              <View className="flex-row flex-wrap gap-2">
                <Chip
                  label="None"
                  selected={dueAt === null}
                  onPress={() => {
                    haptics.tap()
                    editor.form.setValue('dueAt', null)
                    setShowDueDatePicker(false)
                  }}
                />
                <Chip
                  label="In 7 days"
                  onPress={() => {
                    haptics.tap()
                    editor.form.setValue('dueAt', addDays(7))
                    setShowDueDatePicker(true)
                  }}
                />
                <Chip
                  label="In 30 days"
                  onPress={() => {
                    haptics.tap()
                    editor.form.setValue('dueAt', addDays(30))
                    setShowDueDatePicker(true)
                  }}
                />
                <Chip
                  label="Pick date"
                  selected={showDueDatePicker && dueAt !== null}
                  onPress={() => {
                    haptics.tap()
                    if (!dueAt) editor.form.setValue('dueAt', addDays(7))
                    setShowDueDatePicker(true)
                  }}
                />
              </View>

              {showDueDatePicker && dueAt ? (
                <DateTimeField
                  label="Due on"
                  mode="date"
                  value={dueAt}
                  displayValue={editor.dueDisplay}
                  onChange={(d) => editor.form.setValue('dueAt', d)}
                />
              ) : null}
            </View>
          </Field>

          <FormInput
            control={editor.form.control}
            name="note"
            label="Note (optional)"
            placeholder="e.g. Split dinner bill, rent help"
          />

          <ContactPickerSheet
            open={pickerOpen}
            contacts={editor.contacts}
            selectedId={contactId}
            onPick={(id) => editor.form.setValue('contactId', id, { shouldValidate: true })}
            onClose={() => setPickerOpen(false)}
          />
        </>
      )}
    </Screen>
  )
}

/** Record a new loan (F28). Route /loans/new on both apps. */
export function AddLoanScreen() {
  const router = useAppRouter()
  const directionParam = useSearchParam('direction')
  const contactParam = useSearchParam('contact')
  const initialDirection: LoanDirection = directionParam === 'borrowed' ? 'borrowed' : 'lent'

  return (
    <LoanFormBody
      title="Record loan"
      initialDirection={initialDirection}
      initialContactId={contactParam}
      backRoute={ROUTES.loans}
      onSaved={(id) => router.replace(ROUTES.loan(id))}
    />
  )
}

/** Edit an existing loan (F28). Route /loans/[id]/edit on both apps. */
export function EditLoanScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const loans = useLoans()
  const loan = id ? (loans.data?.byId.get(id) ?? null) : null

  if (loans.isPending) {
    return (
      <Screen className="gap-6">
        <ScreenHeader title="Edit loan" onBack={() => router.back(ROUTES.loans)} />
        <LoadingBlock />
      </Screen>
    )
  }

  if (!loan) {
    return (
      <Screen className="gap-6">
        <ScreenHeader title="Edit loan" onBack={() => router.back(ROUTES.loans)} />
        <Text className="text-muted-foreground">This loan no longer exists.</Text>
      </Screen>
    )
  }

  return (
    <LoanFormBody
      title="Edit loan"
      loan={loan}
      backRoute={ROUTES.loan(loan.id)}
      onSaved={() => router.back(ROUTES.loan(loan.id))}
    />
  )
}
