import { Button, SpendyLoader, Text } from '@spendy/ui'
import { View } from 'react-native'

/** Shown while the session and profile load. */
export function SplashView() {
  return (
    <View className="bg-background flex-1 items-center justify-center">
      <SpendyLoader variant="splash" />
    </View>
  )
}

/** Shown for in-screen or section loading states. */
export function LoadingView({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center py-8">
      <SpendyLoader variant="inline" label={label} />
    </View>
  )
}

/** Shown when the profile can't be loaded (usually offline). */
export function LoadErrorView({ onRetry }: { onRetry: () => void }) {
  return (
    <View className="bg-background flex-1 items-center justify-center gap-4 px-5">
      <Text className="text-xl font-semibold">Couldn't load your account</Text>
      <Text className="text-muted-foreground text-center">
        Check your connection and try again.
      </Text>
      <Button onPress={onRetry}>
        <Text>Try again</Text>
      </Button>
    </View>
  )
}
