import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useSignOut } from '../auth/hooks'
import { useProfile } from '../profile/hooks'

/** Shared by apps/web (/) and apps/mobile (index route). Placeholder until F19 lands. */
export function HomeScreen() {
  const name = useProfile().data?.display_name
  const { signOut, isPending } = useSignOut()

  return (
    <Screen className="justify-center gap-6">
      <View className="items-center gap-2">
        <Text className="text-2xl font-semibold tracking-tight">
          {name ? `Hi, ${name}` : 'Spendy'}
        </Text>
        <Text className="text-muted-foreground">What can I still spend today?</Text>
      </View>
      <Button variant="secondary" onPress={signOut} loading={isPending}>
        <Text>Sign out</Text>
      </Button>
    </Screen>
  )
}
