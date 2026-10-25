import { AppTabBar } from '@spendy/app'
import { Tabs } from 'expo-router/js-tabs'

/** Same shared tab bar as the web app; screens draw their own headers. */
export default function TabsLayout() {
  return <Tabs tabBar={() => <AppTabBar />} screenOptions={{ headerShown: false }} />
}
