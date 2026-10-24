import { APP_TIMEZONE } from '@spendy/core'
import { Text } from '@spendy/ui'
import { View } from 'react-native'

/** Shared by apps/web (/) and apps/mobile (index route). Placeholder until F19 lands. */
export function HomeScreen() {
  return (
    <View className="bg-background flex-1 items-center justify-center gap-2 p-4">
      <Text className="text-3xl font-bold">Spendy</Text>
      <Text className="text-muted-foreground">What can I still spend today?</Text>
      <Text className="text-muted-foreground text-xs">{APP_TIMEZONE}</Text>
    </View>
  )
}
