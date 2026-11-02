import { AccountMark, Chip, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import type { Category } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock } from '../accounts/components'
import type { CategoryGroup } from './hooks'

/** A pickable category pill (transaction form, parent picker). */
export function CategoryChip({
  category,
  selected,
  onPress,
}: {
  category: Category
  selected: boolean
  onPress: () => void
}) {
  return (
    <Chip
      label={category.name}
      selected={selected}
      onPress={onPress}
      leading={
        <Icon
          name={category.icon}
          size={16}
          color={selected ? undefined : category.color}
          className={selected ? 'text-primary-foreground' : undefined}
        />
      }
    />
  )
}

/**
 * Category chips grouped by parent, subcategories collapsed by default (F14). A parent with
 * subcategories gets a chevron chip that opens them.
 */
export function CategoryChipGroups({
  groups,
  selectedId,
  onPick,
  isExpanded,
  onToggle,
}: {
  groups: readonly CategoryGroup[]
  selectedId: string | null
  onPick: (id: string) => void
  isExpanded: (id: string) => boolean
  onToggle: (id: string) => void
}) {
  return (
    <View className="gap-3">
      {groups.map(({ parent, children }) => {
        const open = children.length > 0 && isExpanded(parent.id)
        return (
          <View key={parent.id} className="gap-2">
            <View className="flex-row items-center gap-2">
              <CategoryChip
                category={parent}
                selected={parent.id === selectedId}
                onPress={() => onPick(parent.id)}
              />
              {children.length > 0 ? (
                <Chip
                  label={`${children.length}`}
                  role="button"
                  aria-checked={undefined}
                  aria-label={`${open ? 'Hide' : 'Show'} ${parent.name} subcategories`}
                  aria-expanded={open}
                  onPress={() => onToggle(parent.id)}
                  leading={
                    <Icon
                      name={open ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      className="text-muted-foreground"
                    />
                  }
                />
              ) : null}
            </View>
            {open ? (
              <View className="flex-row flex-wrap gap-2 pl-4">
                {children.map((child) => (
                  <CategoryChip
                    key={child.id}
                    category={child}
                    selected={child.id === selectedId}
                    onPress={() => onPick(child.id)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/** A category card row; `side` sits next to it (expand or reorder buttons). */
export function CategoryRow({
  category,
  subtitle,
  onPress,
  side,
}: {
  category: Category
  subtitle?: string
  onPress?: () => void
  side?: ReactNode
}) {
  return (
    <View className="flex-row items-center gap-2">
      <ListRow
        className="flex-1"
        title={category.name}
        subtitle={subtitle}
        onPress={onPress}
        leading={<AccountMark icon={category.icon} color={category.color} />}
        trailing={
          onPress ? <Icon name="chevron-right" className="text-muted-foreground" /> : undefined
        }
      />
      {side}
    </View>
  )
}

/** Up/down buttons for one item in a sibling list. */
export function ReorderButtons({
  name,
  isFirst,
  isLast,
  onUp,
  onDown,
}: {
  name: string
  isFirst: boolean
  isLast: boolean
  onUp: () => void
  onDown: () => void
}) {
  return (
    <View className="flex-row gap-2">
      <IconButton icon="chevron-up" label={`Move ${name} up`} disabled={isFirst} onPress={onUp} />
      <IconButton
        icon="chevron-down"
        label={`Move ${name} down`}
        disabled={isLast}
        onPress={onDown}
      />
    </View>
  )
}

/** Loading or "not found" screen for a category route that has nothing to show yet. */
export function CategoryRouteFallback({
  title,
  isPending,
  isError,
}: {
  title: string
  isPending: boolean
  isError: boolean
}) {
  const router = useAppRouter()
  return (
    <Screen className="gap-6">
      <ScreenHeader title={title} onBack={() => router.back(ROUTES.categories)} />
      {isPending ? (
        <LoadingBlock />
      ) : (
        <Text className="text-muted-foreground">
          {isError ? "Couldn't load this category." : 'This category no longer exists.'}
        </Text>
      )}
    </Screen>
  )
}
