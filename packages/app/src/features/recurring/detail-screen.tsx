import { formatShortDueDate } from '@spendy/core'
import { AccountMark, Button, cn, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { ConfirmBillSheet } from './components'
import { useConfirmBillSheet } from './form-hooks'
import {
  useDeleteRecurring,
  useRecurringRule,
  useSkipRecurring,
  useToggleRecurringPaused,
} from './hooks'

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="border-border flex-row items-center justify-between gap-4 border-b py-3 last:border-b-0">
      <Text className="text-muted-foreground text-sm">{label}</Text>
      <Text className="text-foreground text-right text-sm font-medium">{value}</Text>
    </View>
  )
}

/** Recurring rule detail (F10). Route /recurring/[id] on both apps. */
export function RecurringDetailScreen({ id }: { id: string }) {
  const router = useAppRouter()
  const { rule, isPending, isError, refetch } = useRecurringRule(id)
  const confirmSheet = useConfirmBillSheet()
  const skip = useSkipRecurring()
  const togglePaused = useToggleRecurringPaused()
  const deletion = useDeleteRecurring()

  if (isPending) {
    return (
      <Screen className="gap-5">
        <ScreenHeader title="Recurring" onBack={() => router.back(ROUTES.recurring)} />
        <LoadingBlock />
      </Screen>
    )
  }

  if (isError || !rule) {
    return (
      <Screen className="gap-5">
        <ScreenHeader title="Recurring" onBack={() => router.back(ROUTES.recurring)} />
        <RetryBlock message="Couldn't load this recurring rule." onRetry={() => void refetch()} />
      </Screen>
    )
  }

  const isPaused = rule.pausedAt !== null
  const isIncome = rule.kind === 'income'
  const isOverdue = rule.due.state === 'overdue'

  function handleDelete() {
    if (!rule) return
    deletion.mutate(
      { id: rule.id, note: rule.note },
      { onSuccess: () => router.back(ROUTES.recurring) },
    )
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title={rule.note}
        onBack={() => router.back(ROUTES.recurring)}
        action={
          <IconButton
            icon="pencil"
            label="Edit recurring rule"
            onPress={() => router.push(ROUTES.recurringEdit(rule.id))}
          />
        }
      />

      {/* Midnight Mint Summary Card */}
      <View className="bg-hero gap-4 rounded-xl p-5">
        <View className="flex-row items-center gap-3">
          <AccountMark icon={rule.categoryIcon} color={rule.categoryColor} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-hero-foreground text-base font-semibold" numberOfLines={1}>
              {rule.categoryName}
            </Text>
            <Text className="text-hero-muted text-[13px]" numberOfLines={1}>
              {rule.scheduleLabel}
            </Text>
          </View>
          <View
            className={cn(
              'rounded-full px-3 py-1',
              isOverdue
                ? 'bg-destructive/20'
                : isPaused
                  ? 'bg-secondary/20'
                  : 'bg-primary/20',
            )}
          >
            <Text
              className={cn(
                'text-xs font-semibold',
                isOverdue
                  ? 'text-destructive'
                  : isPaused
                    ? 'text-hero-muted'
                    : 'text-primary',
              )}
            >
              {rule.due.label}
            </Text>
          </View>
        </View>

        <View className="gap-0.5">
          <Text
            className="text-hero-foreground text-[38px] font-bold tabular-nums leading-tight"
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {rule.amountLabel}
          </Text>
          <Text className="text-hero-muted text-[13px]">
            Next due: {formatShortDueDate(rule.nextDueDate)} ·{' '}
            {rule.mode === 'auto' ? 'Auto-posts on due date' : 'Reminds to confirm'}
          </Text>
        </View>
      </View>

      {/* Primary Quick Actions */}
      <View className="gap-2.5">
        {!isPaused ? (
          <Button size="lg" onPress={() => confirmSheet.open(rule)}>
            <Icon name="check" size={18} className="text-primary-foreground" />
            <Text className="ml-1.5">
              {isIncome ? 'Log income now' : 'Pay & log now'}
            </Text>
          </Button>
        ) : null}

        <View className="flex-row gap-2.5">
          {!isPaused ? (
            <Button
              variant="secondary"
              className="flex-1"
              loading={skip.isPending}
              onPress={() => skip.mutate({ ruleId: rule.id, note: rule.note })}
            >
              <Icon name="skip-forward" size={16} className="text-foreground" />
              <Text className="ml-1.5">Skip next</Text>
            </Button>
          ) : null}
          <Button
            variant="secondary"
            className="flex-1"
            loading={togglePaused.isPending}
            onPress={() => togglePaused.mutate({ ruleId: rule.id, paused: !isPaused })}
          >
            <Icon name={isPaused ? 'play' : 'pause'} size={16} className="text-foreground" />
            <Text className="ml-1.5">{isPaused ? 'Resume' : 'Pause'}</Text>
          </Button>
        </View>
      </View>

      {/* Schedule Metadata */}
      <View className="bg-card border-border rounded-lg border px-4">
        <MetaRow label="Account" value={rule.accountName} />
        <MetaRow label="Category" value={rule.categoryName} />
        <MetaRow label="Schedule" value={rule.scheduleLabel} />
        <MetaRow
          label="Posting mode"
          value={rule.mode === 'auto' ? 'Auto-post' : 'Confirm first'}
        />
        {rule.mode === 'confirm' ? (
          <MetaRow
            label="Reminder"
            value={
              rule.remindDaysBefore === 0
                ? 'On due date'
                : `${rule.remindDaysBefore} ${rule.remindDaysBefore === 1 ? 'day' : 'days'} before`
            }
          />
        ) : null}
        <MetaRow
          label="Logged so far"
          value={`${rule.occurrenceCount} ${rule.occurrenceCount === 1 ? 'time' : 'times'}`}
        />
        {rule.endsAt ? <MetaRow label="Ends on" value={formatShortDueDate(rule.endsAt)} /> : null}
        {rule.remainingOccurrences !== null ? (
          <MetaRow label="Remaining cycles" value={String(rule.remainingOccurrences)} />
        ) : null}
      </View>

      <Button
        variant="ghost"
        onPress={handleDelete}
        loading={deletion.isPending}
      >
        <Icon name="trash" size={16} className="text-destructive" />
        <Text className="text-destructive ml-1.5 font-medium">Delete recurring rule</Text>
      </Button>

      <ConfirmBillSheet sheet={confirmSheet} />
    </Screen>
  )
}
