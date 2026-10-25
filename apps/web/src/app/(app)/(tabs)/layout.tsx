'use client'

import { AppTabBar } from '@spendy/app'
import { View } from 'react-native'

export default function TabsLayout({ children }: LayoutProps<'/'>) {
  return (
    <View className="flex-1">
      <View className="flex-1">{children}</View>
      <AppTabBar />
    </View>
  )
}
