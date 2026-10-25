import { formatDayLabel } from '@spendy/core'
import { Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { useProfile } from '../profile/hooks'

/** Home tab. Route / on both apps. Placeholder body until F19 lands. */
export function HomeScreen() {
  const name = useProfile().data?.display_name

  return (
    <Screen className="gap-6">
      <AppTopBar title={name ? `Hi, ${name}` : 'Spendy'} subtitle={formatDayLabel()} />
      <View className="flex-1 items-center justify-center gap-2">
        <Text className="text-muted-foreground">What can I still spend today?</Text>
      </View>
    </Screen>
  )
}
