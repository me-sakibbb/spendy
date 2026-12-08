import { Button, Chip, Icon, SearchInput, Text } from '@spendy/ui'
import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { ReceivableCard, ReceivableSummaryStrip } from './components'
import { useReceivables } from './hooks'

type ReceivableFilter = 'active' | 'expecting' | 'to_disburse' | 'settled'

/** Receivables & Disbursements panel inside Money tab (F53, F54). */
export function ReceivablesPanel() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const receivables = useReceivables()
  const [filter, setFilter] = useState<ReceivableFilter>('active')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    const items = receivables.data?.items ?? []
    let active = 0
    let expecting = 0
    let toDisburse = 0
    let settled = 0
    for (const r of items) {
      if (r.status === 'settled') {
        settled += 1
      } else {
        active += 1
        if (r.remainingToReceive > 0n) expecting += 1
        if (r.netDisbursementBalance > 0n || r.remainingToDisburse > 0n) toDisburse += 1
      }
    }
    return { active, expecting, toDisburse, settled }
  }, [receivables.data])

  const filtered = useMemo(() => {
    const items = receivables.data?.items ?? []
    const q = query.trim().toLowerCase()
    const byStatus = items.filter((r) => {
      if (filter === 'settled') return r.status === 'settled'
      if (filter === 'expecting') return r.status !== 'settled' && r.remainingToReceive > 0n
      if (filter === 'to_disburse')
        return (
          r.status !== 'settled' && (r.netDisbursementBalance > 0n || r.remainingToDisburse > 0n)
        )
      return r.status !== 'settled'
    })
    if (!q) return byStatus
    return byStatus.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.payerLabel.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q),
    )
  }, [receivables.data, filter, query])

  if (receivables.isPending) return <LoadingBlock />
  if (receivables.isError || !receivables.data) {
    return (
      <RetryBlock
        message="Couldn't load your receivables."
        onRetry={() => void receivables.refetch()}
      />
    )
  }

  const hasAny = receivables.data.items.length > 0
  const filterOptions: { value: ReceivableFilter; label: string }[] = [
    { value: 'active', label: counts.active > 0 ? `Active · ${counts.active}` : 'Active' },
    {
      value: 'expecting',
      label: counts.expecting > 0 ? `Expecting · ${counts.expecting}` : 'Expecting',
    },
    {
      value: 'to_disburse',
      label: counts.toDisburse > 0 ? `To disburse · ${counts.toDisburse}` : 'To disburse',
    },
    { value: 'settled', label: counts.settled > 0 ? `Settled · ${counts.settled}` : 'Settled' },
  ]

  return (
    <View className="gap-4">
      <Button className="gap-2" onPress={() => router.push(ROUTES.receivableNew)}>
        <Icon name="plus" size={18} className="text-primary-foreground" />
        <Text>Add receivable</Text>
      </Button>

      {hasAny ? (
        <>
          <ReceivableSummaryStrip
            expectedNetLabel={receivables.data.totalExpectedNetPendingLabel}
            expectedGrossLabel={receivables.data.totalExpectedPendingLabel}
            hasGrossDifference={receivables.data.hasGrossDifference}
            toDisburseLabel={receivables.data.toDisburseLabel}
            preDisbursedLabel={receivables.data.preDisbursedLabel}
            hasToDisburse={receivables.data.hasToDisburse}
            hasPreDisbursed={receivables.data.hasPreDisbursed}
          />

          <SearchInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search receivables or people"
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2"
          >
            {filterOptions.map((opt) => (
              <Chip
                key={opt.value}
                label={opt.label}
                selected={filter === opt.value}
                onPress={() => {
                  haptics.tap()
                  setFilter(opt.value)
                }}
              />
            ))}
          </ScrollView>

          {filtered.length === 0 ? (
            <View className="bg-card border-border items-center gap-1.5 rounded-xl border p-6">
              <Text className="text-sm font-medium">Nothing matches this filter</Text>
              <Text className="text-muted-foreground text-center text-xs">
                Try another filter or search term.
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              {filtered.map((item) => (
                <ReceivableCard
                  key={item.id}
                  item={item}
                  onPress={() => router.push(ROUTES.receivable(item.id))}
                />
              ))}
            </View>
          )}
        </>
      ) : (
        <View className="bg-card border-border items-center gap-2 rounded-xl border p-6">
          <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
            <Icon name="hand-coins" size={20} className="text-link" />
          </View>
          <Text className="text-base font-semibold">No receivables yet</Text>
          <Text className="text-muted-foreground text-center text-xs">
            Track money you’re expecting to receive, and separate what’s your net income from funds
            you’ll disburse to others.
          </Text>
        </View>
      )}
    </View>
  )
}
