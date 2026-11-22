import '../global.css'

import {
  LoadErrorView,
  SpendyProvider,
  SplashView,
  useAuthStatus,
  type DeviceStorage,
} from '@spendy/app'
import { getRandomBytes } from 'expo-crypto'
import { Stack } from 'expo-router'
import Storage from 'expo-sqlite/kv-store'
import { StatusBar } from 'expo-status-bar'

import { readPhoneContacts } from '../lib/contacts'
import { signInWithGoogle, signOutOfGoogle } from '../lib/google'
import { haptics } from '../lib/haptics'
import { supabase } from '../lib/supabase'

const deviceStorage: DeviceStorage = {
  getItem: (key) => Storage.getItemAsync(key),
  setItem: (key, value) => Storage.setItemAsync(key, value),
  removeItem: async (key) => {
    await Storage.removeItemAsync(key)
  },
}

export default function RootLayout() {
  return (
    <SpendyProvider
      supabase={supabase}
      storage={deviceStorage}
      signInWithGoogle={signInWithGoogle}
      onSignOut={signOutOfGoogle}
      randomBytes={getRandomBytes}
      haptics={haptics}
      readPhoneContacts={readPhoneContacts}
      apiUrl={process.env.EXPO_PUBLIC_API_URL}
    >
      <RootNavigator />
      <StatusBar style="auto" />
    </SpendyProvider>
  )
}

/** Exactly one route group is reachable for each auth status (see useAuthStatus). */
function RootNavigator() {
  const { status, retry } = useAuthStatus()

  if (status === 'loading') return <SplashView />
  if (status === 'error') return <LoadErrorView onRetry={retry} />

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'onboarding'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  )
}
