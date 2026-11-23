import { Chip, Icon, PressableScale, Text } from '@spendy/ui'
import { useMemo, useState } from 'react'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { SectionHeader } from '../home/components'
import { ConfirmBillSheet, RecurringHero, RecurringRow } from './components'
import { useConfirmBillSheet, type RecurringPresetKey } from './form-hooks'
import { useRecurringRules } from './hooks'

type FilterTab = 'all' | 'expense' | 'income' | 'paused'

const FILTER_OPTIONS: { value: FilterTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Bills & expenses' },
  { value: 'income', label: 'Income' },
  { value: 'paused', label: 'Paused' },
]

const STARTERS: { key: RecurringPresetKey; title: string; subtitle: string; icon: string }[] = [
  { key: 'rent', title: 'House rent', subtitle: 'Monthly · Remind to confirm', icon: 'house' },
  {
    key: 'electricity',
    title: 'Electricity bill',
    subtitle: 'Monthly · Variable amount',
    icon: 'zap',
  },
  { key: 'internet', title: 'Internet / Wi-Fi', subtitle: 'Monthly · Auto-post', icon: 'wifi' },
  {
    key: 'subscriptions',
    title: 'Subscriptions',
    subtitle: 'Monthly · Auto-post',
    icon: 'repeat',
  },
  { key: 'salary', title: 'Monthly salary', subtitle: 'Monthly · Income', icon: 'briefcase' },
]

/**
 * Recurring Hub (F10), embedded inside the Activity tab behind `All | Recurring`.
 * Shows Midnight Mint monthly fixed-cost hero, due-now action queue, upcoming timeline and paused rules.
 */
export function RecurringPanel() {
  const router = useAppRouter()
  const { data, isPending, isError, refetch } = useRecurringRules()
  const confirmSheet = useConfirmBillSheet()
  const [filter, setFilter] = useState<FilterTab>('all')

  const filtered = useMemo(() => {
    if (!data) return null
    if (filter === 'paused') {
      return { dueNow: [], upcoming: [], paused: data.paused }
    }
    const matches = (kind: 'expense' | 'income') => filter === 'all' || kind === filter
    return {
      dueNow: data.dueNow.filter((r) => matches(r.kind)),
      upcoming: data.upcoming.filter((r) => matches(r.kind)),
      paused: data.paused.filter((r) => matches(r.kind)),
    }
  }, [data, filter])

  if (isPending) return <LoadingBlock />
  if (isError || !data || !filtered) {
    return <RetryBlock message="Couldn't load recurring rules." onRetry={() => void refetch()} />
  }

  const isEmpty = data.items.length === 0

  return (
    <View className="gap-5 pb-28">
      <RecurringHero summary={data.summary} onAdd={() => router.push(ROUTES.recurringNew)} />

      {isEmpty ? (
        <View className="gap-3">
          <View className="bg-card border-border gap-1 rounded-lg border p-4">
            <Text className="text-[15px] font-semibold">Never miss a bill or payday</Text>
            <Text className="text-muted-foreground text-[13px] leading-5">
              Set up rent, utilities, subscriptions or salary once. Auto-post fixed amounts or get
              a 1-tap reminder for variable bills.
            </Text>
          </View>

          <SectionHeader title="Quick starters" />
          <View className="gap-2.5">
            {STARTERS.map((s) => (
              <PressableScale
                key={s.key}
                role="button"
                aria-label={`Set up ${s.title}`}
                onPress={() => router.push(`${ROUTES.recurringNew}?preset=${s.key}`)}
              >
                <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3.5">
                  <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
                    <Icon name={s.icon} size={18} className="text-link" />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-[15px] font-medium">{s.title}</Text>
                    <Text className="text-muted-foreground text-[13px]">{s.subtitle}</Text>
                  </View>
                  <Icon name="chevron-right" size={16} className="text-muted-foreground" />
                </View>
              </PressableScale>
            ))}
          </View>
        </View>
      ) : (
        <>
          <View className="flex-row flex-wrap gap-2">
            {FILTER_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                label={opt.label}
                selected={filter === opt.value}
                onPress={() => setFilter(opt.value)}
              />
            ))}
          </View>

          {filtered.dueNow.length > 0 ? (
            <View className="gap-2">
              <SectionHeader title={`Due now (${filtered.dueNow.length})`} />
              <View className="gap-2.5">
                {filtered.dueNow.map((item) => (
                  <RecurringRow
                    key={item.id}
                    item={item}
                    onPress={() => router.push(ROUTES.recurringDetail(item.id))}
                    onQuickConfirm={() => confirmSheet.open(item)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {filtered.upcoming.length > 0 ? (
            <View className="gap-2">
              <SectionHeader title="Upcoming" />
              <View className="gap-2.5">
                {filtered.upcoming.map((item) => (
                  <RecurringRow
                    key={item.id}
                    item={item}
                    onPress={() => router.push(ROUTES.recurringDetail(item.id))}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {filtered.paused.length > 0 ? (
            <View className="gap-2">
              <SectionHeader title="Paused & ended" />
              <View className="gap-2.5">
                {filtered.paused.map((item) => (
                  <RecurringRow
                    key={item.id}
                    item={item}
                    onPress={() => router.push(ROUTES.recurringDetail(item.id))}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {filtered.dueNow.length === 0 &&
          filtered.upcoming.length === 0 &&
          filtered.paused.length === 0 ? (
            <Text className="text-muted-foreground py-4 text-center text-sm">
              No recurring rules in this view.
            </Text>
          ) : null}
        </>
      )}

      <ConfirmBillSheet sheet={confirmSheet} />
    </View>
  )
}
