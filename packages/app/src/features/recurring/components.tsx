import {
  RECURRING_FREQ_LABELS,
  RECURRING_FREQS,
  RECURRING_INTERVAL_UNITS,
  REMIND_DAYS_OPTIONS,
  WEEKDAY_LETTER_LABELS,
  type RecurringEndKind,
  type RecurringIntervalUnit,
  type RecurringMode,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  Choice,
  cn,
  Field,
  Icon,
  Input,
  PressableScale,
  Switch,
  Text,
} from '@spendy/ui'
import { Pressable, ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { AccountChips } from '../transactions/components'
import type { ConfirmBillSheetModel, RecurringEditor } from './form-hooks'
import type { RecurringRuleItem, RecurringSummary } from './hooks'

// ---------------------------------------------------------------------------
// Midnight Mint Hero Card (Monthly Fixed Outflow + Upcoming 7-day preview)
// ---------------------------------------------------------------------------

export function RecurringHero({
  summary,
  onAdd,
}: {
  summary: RecurringSummary
  onAdd: () => void
}) {
  return (
    <View className="bg-hero gap-4 rounded-xl p-5">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text className="text-hero-muted text-[13px] font-medium">
            Estimated monthly bills
          </Text>
          <Text
            className="text-hero-foreground text-[38px] font-bold tabular-nums leading-tight tracking-tight"
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {summary.monthlyOutflowLabel}
          </Text>
        </View>
        <PressableScale
          role="button"
          aria-label="New recurring bill or income"
          onPress={onAdd}
        >
          <View className="bg-primary h-11 flex-row items-center gap-1.5 rounded-full px-4">
            <Icon name="plus" size={16} className="text-primary-foreground" />
            <Text className="text-primary-foreground text-sm font-semibold">New</Text>
          </View>
        </PressableScale>
      </View>

      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1.5">
        <View className="flex-row items-center gap-1.5">
          <Icon name="calendar-clock" size={14} className="text-primary" />
          <Text className="text-hero-muted text-[13px] tabular-nums">
            {summary.dueSoonCount === 0
              ? 'Nothing due in next 7 days'
              : `${summary.dueSoonCount} due in 7d · ${summary.dueSoonTotalLabel}`}
          </Text>
        </View>
        {summary.monthlyIncomeBase > 0n ? (
          <View className="flex-row items-center gap-1.5">
            <Icon name="trending-up" size={14} className="text-primary" />
            <Text className="text-primary text-[13px] font-medium tabular-nums">
              {summary.monthlyIncomeLabel}/mo income
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Recurring Rule Row
// ---------------------------------------------------------------------------

export function RecurringRow({
  item,
  onPress,
  onQuickConfirm,
}: {
  item: RecurringRuleItem
  onPress: () => void
  onQuickConfirm?: () => void
}) {
  const isOverdue = item.due.state === 'overdue'
  const isDueToday = item.due.state === 'due_today'
  const isPaused = item.due.state === 'paused' || item.due.state === 'ended'
  const isIncome = item.kind === 'income'

  return (
    <PressableScale
      role="button"
      aria-label={`${item.note}, ${item.due.label}, ${item.amountLabel}`}
      onPress={onPress}
    >
      <View
        className={cn(
          'bg-card border-border gap-3 rounded-lg border px-4 py-3.5',
          isPaused && 'opacity-70',
        )}
      >
        <View className="flex-row items-center gap-3">
          <AccountMark icon={item.categoryIcon} color={item.categoryColor} />

          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Text className="text-[15px] font-semibold" numberOfLines={1}>
                {item.note}
              </Text>
              {item.mode === 'auto' && !isPaused ? (
                <View className="bg-secondary rounded-full px-2 py-0.5">
                  <Text className="text-muted-foreground text-[11px] font-semibold">Auto</Text>
                </View>
              ) : null}
            </View>
            <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
              {item.scheduleLabel} · {item.accountName}
            </Text>
          </View>

          <View className="shrink-0 items-end gap-0.5">
            <Text
              className={cn(
                'text-[15px] font-semibold tabular-nums',
                isIncome ? 'text-income' : 'text-expense',
              )}
              numberOfLines={1}
            >
              {item.amountLabel}
            </Text>
            <Text
              className={cn(
                'text-[12px] font-medium',
                isOverdue
                  ? 'text-destructive'
                  : isDueToday
                    ? 'text-link'
                    : 'text-muted-foreground',
              )}
              numberOfLines={1}
            >
              {item.due.label}
            </Text>
          </View>
        </View>

        {item.needsAction && onQuickConfirm ? (
          <View className="border-border flex-row items-center justify-between border-t pt-2.5">
            <Text className="text-muted-foreground text-xs">
              {isIncome ? 'Ready to receive' : 'Ready to pay & log'}
            </Text>
            <Pressable
              role="button"
              aria-label={`Confirm ${item.note}`}
              onPress={(e) => {
                e.stopPropagation?.()
                onQuickConfirm()
              }}
              className="bg-primary h-8 flex-row items-center gap-1.5 rounded-full px-3.5 active:opacity-80"
            >
              <Icon name="check" size={14} className="text-primary-foreground" />
              <Text className="text-primary-foreground text-xs font-semibold">
                {isIncome ? 'Confirm' : 'Pay & log'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </PressableScale>
  )
}

// ---------------------------------------------------------------------------
// Confirm Bill Bottom Sheet (1-tap log + editable amount for variable bills)
// ---------------------------------------------------------------------------

export function ConfirmBillSheet({ sheet }: { sheet: ConfirmBillSheetModel }) {
  const rule = sheet.rule
  const isIncome = rule?.kind === 'income'

  return (
    <BottomSheet
      open={Boolean(rule)}
      onClose={sheet.close}
      label={isIncome ? 'Confirm recurring income' : 'Confirm recurring bill'}
    >
      {rule ? (
        <View className="gap-4">
          <View className="flex-row items-center gap-3">
            <AccountMark icon={rule.categoryIcon} color={rule.categoryColor} />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text role="heading" className="text-lg font-semibold tracking-tight" numberOfLines={1}>
                {rule.note}
              </Text>
              <Text className="text-muted-foreground text-xs">
                {rule.due.label} · {rule.scheduleLabel}
              </Text>
            </View>
          </View>

          <Field
            label={`Amount (${sheet.asset})`}
            hint="Adjust if this cycle's bill is different (e.g. electricity or gas)."
            error={sheet.error ?? undefined}
          >
            <Input
              value={sheet.amountText}
              onChangeText={sheet.setAmountText}
              keyboardType="decimal-pad"
              placeholder="0"
              className="font-semibold tabular-nums"
            />
          </Field>

          <Field label="Account">
            <AccountChips
              accounts={sheet.accountOptions}
              selectedId={sheet.accountId}
              onPick={sheet.setAccountId}
            />
          </Field>

          <DateTimeField
            label="Date"
            mode="date"
            value={sheet.occurredAt}
            displayValue={sheet.occurredAtLabel}
            onChange={sheet.setOccurredAt}
            maximumDate={new Date()}
          />

          <Field label="Note">
            <Input
              value={sheet.note}
              onChangeText={sheet.setNote}
              placeholder="Bill name or note"
              maxLength={200}
            />
          </Field>

          <View className="gap-2.5 pt-1">
            <Button
              size="lg"
              loading={sheet.isConfirming}
              disabled={sheet.isSkipping}
              onPress={sheet.handleConfirm}
            >
              <Text>{isIncome ? 'Confirm & log income' : 'Confirm & log bill'}</Text>
            </Button>
            <Button
              variant="secondary"
              loading={sheet.isSkipping}
              disabled={sheet.isConfirming}
              onPress={sheet.handleSkip}
            >
              <Icon name="skip-forward" size={16} className="text-foreground" />
              <Text className="ml-1.5">Skip this cycle</Text>
            </Button>
          </View>
        </View>
      ) : null}
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------
// Interactive Schedule Picker (for New/Edit Recurring Rule)
// ---------------------------------------------------------------------------

const UNIT_LABELS: Record<RecurringIntervalUnit, string> = {
  day: 'Days',
  week: 'Weeks',
  month: 'Months',
  year: 'Years',
}

const END_LABELS: Record<RecurringEndKind, string> = {
  never: 'Never',
  on_date: 'On date',
  after_count: 'After N times',
}

export function SchedulePicker({ editor }: { editor: RecurringEditor }) {
  const { values } = editor
  const effectiveUnit =
    values.freq === 'custom'
      ? values.intervalUnit
      : values.freq === 'daily'
        ? 'day'
        : values.freq === 'weekly'
          ? 'week'
          : values.freq === 'monthly'
            ? 'month'
            : 'year'

  return (
    <View className="gap-4">
      {/* Live schedule preview pill */}
      <View className="bg-secondary border-border flex-row items-center gap-2.5 rounded-lg border px-3.5 py-3">
        <Icon name="repeat" size={16} className="text-link" />
        <Text className="text-foreground flex-1 text-[13px] font-medium">
          {editor.schedulePreview}
        </Text>
      </View>

      {/* Frequency pills */}
      <Field label="Repeats">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-2"
        >
          {RECURRING_FREQS.map((freq) => (
            <Chip
              key={freq}
              label={RECURRING_FREQ_LABELS[freq]}
              selected={values.freq === freq}
              onPress={() => editor.setFreq(freq)}
            />
          ))}
        </ScrollView>
      </Field>

      {/* Custom interval stepper + unit */}
      {values.freq === 'custom' ? (
        <Field label="Repeat every">
          <View className="gap-2.5">
            <View className="flex-row items-center gap-3">
              <Pressable
                role="button"
                aria-label="Decrease interval"
                onPress={() => editor.setIntervalCount(values.intervalCount - 1)}
                className="bg-secondary h-11 w-11 items-center justify-center rounded-md active:opacity-70"
              >
                <Text className="text-lg font-semibold">−</Text>
              </Pressable>
              <View className="bg-card border-border h-11 min-w-[64px] items-center justify-center rounded-md border px-4">
                <Text className="text-base font-semibold tabular-nums">{values.intervalCount}</Text>
              </View>
              <Pressable
                role="button"
                aria-label="Increase interval"
                onPress={() => editor.setIntervalCount(values.intervalCount + 1)}
                className="bg-secondary h-11 w-11 items-center justify-center rounded-md active:opacity-70"
              >
                <Text className="text-lg font-semibold">+</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              {RECURRING_INTERVAL_UNITS.map((unit) => (
                <Chip
                  key={unit}
                  label={UNIT_LABELS[unit]}
                  selected={values.intervalUnit === unit}
                  onPress={() => editor.setIntervalUnit(unit)}
                />
              ))}
            </ScrollView>
          </View>
        </Field>
      ) : null}

      {/* Weekday circular toggles */}
      {effectiveUnit === 'week' ? (
        <Field label="On days">
          <View className="flex-row justify-between gap-1.5">
            {WEEKDAY_LETTER_LABELS.map((letter, idx) => {
              const active = values.byWeekday.includes(idx)
              return (
                <Pressable
                  key={idx}
                  role="button"
                  aria-label={`Weekday ${idx}`}
                  onPress={() => editor.toggleWeekday(idx)}
                  className={cn(
                    'h-11 w-11 items-center justify-center rounded-full border',
                    active
                      ? 'bg-primary border-primary'
                      : 'bg-secondary border-border',
                  )}
                >
                  <Text
                    className={cn(
                      'text-sm font-semibold',
                      active ? 'text-primary-foreground' : 'text-foreground',
                    )}
                  >
                    {letter}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </Field>
      ) : null}

      {/* Monthly last-day toggle */}
      {effectiveUnit === 'month' ? (
        <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-lg border px-4 py-3">
          <View className="flex-1 gap-0.5">
            <Text className="text-sm font-medium">Always on last day of month</Text>
            <Text className="text-muted-foreground text-xs">
              Adjusts automatically for 28, 30 and 31-day months
            </Text>
          </View>
          <Switch
            checked={values.byMonthday === -1}
            onCheckedChange={editor.setLastDayOfMonth}
            aria-label="Always on last day of month"
          />
        </View>
      ) : null}

      {/* Next / First due date (future dates allowed!) */}
      <DateTimeField
        label="Next due date"
        mode="date"
        value={editor.nextDueDateObj}
        displayValue={editor.nextDueDateLabel}
        onChange={editor.setNextDueDate}
        error={editor.form.formState.errors.nextDueDate?.message}
      />

      {/* Posting mode */}
      <Field label="When due">
        <View role="radiogroup" className="gap-2.5">
          {(
            [
              {
                value: 'confirm' as RecurringMode,
                title: 'Remind me to confirm',
                description: 'Shows in Reminders — tap to log or tweak variable bill amounts',
              },
              {
                value: 'auto' as RecurringMode,
                title: 'Auto-post automatically',
                description: 'Logs to your ledger on the due date (great for fixed subscriptions)',
              },
            ] as const
          ).map((opt) => (
            <Choice
              key={opt.value}
              selected={values.mode === opt.value}
              onPress={() => editor.form.setValue('mode', opt.value)}
              title={opt.title}
              description={opt.description}
            />
          ))}
        </View>
      </Field>

      {/* Remind before */}
      {values.mode === 'confirm' ? (
        <Field label="Remind before due">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            {REMIND_DAYS_OPTIONS.map((days) => (
              <Chip
                key={days}
                label={days === 0 ? 'Same day' : days === 1 ? '1 day' : `${days} days`}
                selected={values.remindDaysBefore === days}
                onPress={() => editor.form.setValue('remindDaysBefore', days)}
              />
            ))}
          </ScrollView>
        </Field>
      ) : null}

      {/* End condition */}
      <Field label="Ends">
        <View className="gap-2.5">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            {(['never', 'on_date', 'after_count'] as RecurringEndKind[]).map((kind) => (
              <Chip
                key={kind}
                label={END_LABELS[kind]}
                selected={values.endKind === kind}
                onPress={() => {
                  editor.form.setValue('endKind', kind)
                  if (kind === 'on_date' && !values.endsAt) {
                    editor.form.setValue('endsAt', values.nextDueDate)
                  }
                  if (kind === 'after_count' && !values.remainingOccurrences) {
                    editor.form.setValue('remainingOccurrences', 12)
                  }
                }}
              />
            ))}
          </ScrollView>

          {values.endKind === 'on_date' ? (
            <DateTimeField
              label="End date"
              mode="date"
              value={editor.endsAtDateObj}
              displayValue={editor.endsAtLabel}
              onChange={editor.setEndsAt}
            />
          ) : null}

          {values.endKind === 'after_count' ? (
            <Input
              value={String(values.remainingOccurrences ?? '')}
              onChangeText={(txt) => {
                const n = Number(txt.replace(/\D/g, ''))
                editor.form.setValue('remainingOccurrences', n > 0 ? Math.min(999, n) : null)
              }}
              keyboardType="number-pad"
              placeholder="e.g. 12"
            />
          ) : null}
        </View>
      </Field>
    </View>
  )
}
