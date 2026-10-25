import type { SpendyClient } from '@spendy/supabase'
import { createContext, useContext } from 'react'

/**
 * - `signed-in`: a session now exists (native account picker).
 * - `redirecting`: the browser is leaving for Google and comes back through /auth/callback (web).
 * - `cancelled`: the user closed the picker; not an error.
 */
export type GoogleSignInResult = 'signed-in' | 'redirecting' | 'cancelled'

/** Small async key-value store on the device (localStorage on web, SQLite on Android). */
export type DeviceStorage = {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

/** Platform glue each app supplies; shared screens never import platform SDKs directly. */
export type PlatformServices = {
  supabase: SpendyClient
  storage: DeviceStorage
  signInWithGoogle: () => Promise<GoogleSignInResult>
  /** Extra cleanup on sign out, e.g. forgetting the Google account on Android. */
  onSignOut?: () => Promise<void>
}

export const ServicesContext = createContext<PlatformServices | null>(null)

export function useServices() {
  const services = useContext(ServicesContext)
  if (!services) throw new Error('useServices must be used inside <SpendyProvider>')
  return services
}

export function useSupabase() {
  return useServices().supabase
}
