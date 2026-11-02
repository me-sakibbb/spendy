import { Button, Icon, Screen, ScreenHeader, SegmentedControl, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { KIND_OPTIONS } from '../transactions/form-hooks'
import { CategoryRow, ReorderButtons } from './components'
import { useCategoriesScreen } from './hooks'

/** Manage categories (F14), opened from Settings. Route /categories on both apps. */
export function CategoriesScreen() {
  const router = useAppRouter()
  const screen = useCategoriesScreen()
  const { groups, expanded, reorder } = screen
  const parents = groups.map((g) => g.parent)

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title="Categories"
        onBack={() => router.back(ROUTES.settings)}
        action={
          groups.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={reorder.isReordering ? reorder.done : reorder.start}
            >
              <Text className="text-link font-semibold">
                {reorder.isReordering ? 'Done' : 'Reorder'}
              </Text>
            </Button>
          ) : null
        }
      />

      <SegmentedControl
        label="Category type"
        options={KIND_OPTIONS}
        value={screen.kind}
        onChange={screen.setKind}
      />

      {screen.isPending ? (
        <LoadingBlock />
      ) : screen.isError ? (
        <RetryBlock message="Couldn't load your categories." onRetry={screen.refetch} />
      ) : (
        <>
          <View className="gap-2.5">
            <FormError message={reorder.error} />
            {groups.map(({ parent, children }, i) => {
              const open = children.length > 0 && expanded.isExpanded(parent.id)
              return (
                <View key={parent.id} className="gap-2.5">
                  <CategoryRow
                    category={parent}
                    subtitle={
                      children.length > 0
                        ? `${children.length} ${children.length === 1 ? 'subcategory' : 'subcategories'}`
                        : undefined
                    }
                    onPress={
                      reorder.isReordering
                        ? undefined
                        : () => router.push(ROUTES.category(parent.id))
                    }
                    side={
                      reorder.isReordering ? (
                        <ReorderButtons
                          name={parent.name}
                          isFirst={i === 0}
                          isLast={i === groups.length - 1}
                          onUp={() => reorder.moveUp(parents, parent.id)}
                          onDown={() => reorder.moveDown(parents, parent.id)}
                        />
                      ) : children.length > 0 ? (
                        <IconButton
                          icon={open ? 'chevron-up' : 'chevron-down'}
                          label={`${open ? 'Hide' : 'Show'} ${parent.name} subcategories`}
                          onPress={() => expanded.toggle(parent.id)}
                        />
                      ) : (
                        /* Keeps every row the same width as those with a button. */
                        <View className="w-11" />
                      )
                    }
                  />
                  {open ? (
                    <View className="gap-2.5 pl-6">
                      {children.map((child, j) => (
                        <CategoryRow
                          key={child.id}
                          category={child}
                          onPress={
                            reorder.isReordering
                              ? undefined
                              : () => router.push(ROUTES.category(child.id))
                          }
                          side={
                            reorder.isReordering ? (
                              <ReorderButtons
                                name={child.name}
                                isFirst={j === 0}
                                isLast={j === children.length - 1}
                                onUp={() => reorder.moveUp(children, child.id)}
                                onDown={() => reorder.moveDown(children, child.id)}
                              />
                            ) : (
                              /* Keeps every row the same width as those with a button. */
                              <View className="w-11" />
                            )
                          }
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              )
            })}
            {groups.length === 0 ? (
              <Text className="text-muted-foreground">No categories of this type yet.</Text>
            ) : null}
          </View>

          {!reorder.isReordering ? (
            <View className="gap-3">
              <Button
                className="gap-2"
                onPress={() => router.push(ROUTES.categoryNew(screen.kind))}
              >
                <Icon name="plus" size={20} className="text-primary-foreground" />
                <Text>Add category</Text>
              </Button>
              {screen.archivedCount > 0 ? (
                <Button variant="secondary" onPress={() => router.push(ROUTES.categoriesArchived)}>
                  <Text>Archived ({screen.archivedCount})</Text>
                </Button>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  )
}
