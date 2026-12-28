import { Skeleton, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import { RetryBlock } from '../accounts/components'
import { ActivityRow } from '../activity/components'
import type { ActivityRowItem } from '../activity/hooks'
import { SectionHeader } from './components'

/** This month's latest transactions; a tap opens the details sheet (F9). */
export function RecentActivity({
  pending,
  hasPending = false,
  rows,
  isPending,
  isError,
  emptyLabel,
  onRetry,
  onOpen,
  onSeeAll,
}: {
  pending?: ReactNode
  hasPending?: boolean
  rows: ActivityRowItem[]
  isPending: boolean
  isError: boolean
  emptyLabel: string
  onRetry: () => void
  onOpen: (id: string) => void
  onSeeAll: () => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Recent activity" actionLabel="See all" onAction={onSeeAll} />
      {pending}
      {isPending ? (
        <View className="gap-2.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </View>
      ) : isError ? (
        <RetryBlock message="Couldn't load recent transactions." onRetry={onRetry} />
      ) : rows.length === 0 ? (
        hasPending ? null : (
          <View className="bg-card border-border rounded-lg border px-4 py-6">
            <Text className="text-muted-foreground text-center">{emptyLabel}</Text>
          </View>
        )
      ) : (
        <View className="gap-2.5">
          {rows.map((row) => (
            <ActivityRow key={row.key} item={row} onPress={() => onOpen(row.id)} />
          ))}
        </View>
      )}
    </View>
  )
}
