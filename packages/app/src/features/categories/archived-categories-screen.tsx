import { Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { CategoryRow } from './components'
import { useArchivedCategories } from './hooks'

/** Archived categories (F14); open one to restore it. Route /categories/archived on both apps. */
export function ArchivedCategoriesScreen() {
  const router = useAppRouter()
  const archived = useArchivedCategories()

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Archived categories" onBack={() => router.back(ROUTES.categories)} />
      {archived.isPending ? (
        <LoadingBlock />
      ) : archived.isError ? (
        <RetryBlock
          message="Couldn't load your categories."
          onRetry={() => void archived.refetch()}
        />
      ) : archived.items.length === 0 ? (
        <Text className="text-muted-foreground">No archived categories.</Text>
      ) : (
        <View className="gap-2.5">
          <Text className="text-muted-foreground text-sm">
            Not offered for new entries. Open one to restore it; a category's subcategories come
            back with it.
          </Text>
          {archived.items.map(({ category, subtitle }) => (
            <CategoryRow
              key={category.id}
              category={category}
              subtitle={subtitle}
              onPress={() => router.push(ROUTES.category(category.id))}
            />
          ))}
        </View>
      )}
    </Screen>
  )
}
