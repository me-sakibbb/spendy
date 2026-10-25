import { Text } from '@spendy/ui'
import { View } from 'react-native'

/** Body of a screen whose feature hasn't landed yet. Remove with the feature. */
export function PlaceholderNote({ title, feature }: { title: string; feature: string }) {
  return (
    <View className="bg-card border-border items-center gap-1 rounded-lg border px-4 py-8">
      <Text className="font-semibold">{title}</Text>
      <Text className="text-muted-foreground text-[13px]">Coming with {feature}</Text>
    </View>
  )
}
