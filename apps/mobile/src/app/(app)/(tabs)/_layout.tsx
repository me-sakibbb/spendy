import { AppTabBar } from '@spendy/app'
import { Tabs } from 'expo-router/js-tabs'

/**
 * Same shared tab bar as the web app; screens draw their own headers.
 * Expo Router 58 only renders tabs declared as `<Tabs.Screen>` children (undeclared
 * filesystem routes are hidden, leaving the navigator blank).
 */
export default function TabsLayout() {
  return (
    <Tabs tabBar={() => <AppTabBar />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="budgets" />
      <Tabs.Screen name="money" />
    </Tabs>
  )
}
