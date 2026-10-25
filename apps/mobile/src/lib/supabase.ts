import { createSpendyClient } from '@spendy/supabase'
import { AppState } from 'react-native'

import { encryptedStorage } from './encrypted-storage'

// EXPO_PUBLIC_* values are inlined into the bundle; only public keys belong here.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. Copy apps/mobile/.env.example to .env.',
  )
}

export const supabase = createSpendyClient(url, anonKey, {
  auth: {
    storage: encryptedStorage,
    autoRefreshToken: true,
    persistSession: true,
    // There's no URL to read a session from on Android.
    detectSessionInUrl: false,
  },
})

// Refresh tokens only while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active') void supabase.auth.startAutoRefresh()
  else void supabase.auth.stopAutoRefresh()
})
