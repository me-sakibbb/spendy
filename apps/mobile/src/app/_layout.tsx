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
import { Stack, usePathname } from 'expo-router'
import Storage from 'expo-sqlite/kv-store'
import { StatusBar } from 'expo-status-bar'
import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react'

import { UpdatePrompt } from '../components/update-prompt'
import {
  captureMobileException,
  installMobileErrorTracking,
  mobileAnalytics,
} from '../lib/analytics'
import { hasPhoneContactsPermission, readPhoneContacts } from '../lib/contacts'
import { exportFile } from '../lib/export-file'
import { signInWithGoogle, signOutOfGoogle } from '../lib/google'
import { haptics } from '../lib/haptics'
import { nfcReader } from '../lib/nfc'
import { notificationReader } from '../lib/notifications'
import { smsReader } from '../lib/sms'
import { supabase } from '../lib/supabase'

const deviceStorage: DeviceStorage = {
  getItem: (key) => Storage.getItemAsync(key),
  setItem: (key, value) => Storage.setItemAsync(key, value),
  removeItem: async (key) => {
    await Storage.removeItemAsync(key)
  },
}

/** Captures uncaught React render errors and reports them to PostHog Error Tracking. */
class MobileErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    captureMobileException(error, {
      handled: false,
      componentStack: info.componentStack ?? undefined,
    })
  }

  override render() {
    if (this.state.hasError) {
      return <LoadErrorView onRetry={() => this.setState({ hasError: false })} />
    }
    return this.props.children
  }
}

export default function RootLayout() {
  const identifiedUserId = useRef<string | null>(null)
  const pathname = usePathname()

  useEffect(() => {
    installMobileErrorTracking()
  }, [])

  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (identifiedUserId.current) mobileAnalytics.reset?.()
        identifiedUserId.current = null
        return
      }
      const user = session?.user
      if (!user || identifiedUserId.current === user.id) return
      if (identifiedUserId.current) mobileAnalytics.reset?.()

      const props: Record<string, string> = {}
      if (user.email) props.email = user.email
      const displayName = user.user_metadata?.full_name ?? user.user_metadata?.name
      if (typeof displayName === 'string') props.name = displayName

      mobileAnalytics.identify?.(user.id, props)
      identifiedUserId.current = user.id
    })
    return () => authListener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (pathname) mobileAnalytics.screen?.(pathname)
  }, [pathname])

  return (
    <SpendyProvider
      supabase={supabase}
      storage={deviceStorage}
      signInWithGoogle={signInWithGoogle}
      onSignOut={signOutOfGoogle}
      randomBytes={getRandomBytes}
      haptics={haptics}
      hasPhoneContactsPermission={hasPhoneContactsPermission}
      readPhoneContacts={readPhoneContacts}
      smsReader={smsReader}
      notificationReader={notificationReader}
      nfcReader={nfcReader}
      exportFile={exportFile}
      analytics={mobileAnalytics}
      apiUrl={process.env.EXPO_PUBLIC_API_URL}
    >
      <MobileErrorBoundary>
        <RootNavigator />
      </MobileErrorBoundary>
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
