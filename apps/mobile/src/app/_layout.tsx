import '../global.css'

import {
  LoadErrorView,
  ROUTES,
  SpendyProvider,
  SplashView,
  useAuthStatus,
  type DeviceStorage,
} from '@spendy/app'
import { getRandomBytes } from 'expo-crypto'
import { Stack } from 'expo-router'
import Storage from 'expo-sqlite/kv-store'
import { StatusBar } from 'expo-status-bar'

import { UpdatePrompt } from '../components/update-prompt'
import { readPhoneContacts } from '../lib/contacts'
import { exportFile } from '../lib/export-file'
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
      exportFile={exportFile}
      apiUrl={process.env.EXPO_PUBLIC_API_URL}
    >
      <RootNavigator />
      <UpdatePrompt />
      <StatusBar style="auto" />
    </SpendyProvider>
  )
}

/** Exactly one route group is reachable for each auth status (see useAuthStatus). */
function RootNavigator() {
  const { status, retry } = useAuthStatus()

  if (status === 'loading') return <SplashView />
  if (status === 'error') return <LoadErrorView onRetry={retry} />

  // Expo Router 58 redirects guarded screens to `redirectTo` (defaulting to the
  // first unguarded sibling's context key, e.g. `/(auth)`). Because `(auth)` has
  // no `index` route, point every inactive group at the active landing route.
  const redirectTo =
    status === 'signedOut'
      ? ROUTES.welcome
      : status === 'onboarding'
        ? ROUTES.onboarding
        : ROUTES.home

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedOut'} redirectTo={redirectTo}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'onboarding'} redirectTo={redirectTo}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'ready'} redirectTo={redirectTo}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  )
}
