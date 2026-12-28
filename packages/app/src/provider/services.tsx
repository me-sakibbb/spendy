import type { SpendyClient } from '@spendy/supabase'
import { createContext, useContext } from 'react'

import type { LedgerRepository } from '../data/ledger'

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

/** Haptic feedback (Android). Web has none, so shared code calls it through useHaptics(). */
export type Haptics = {
  /** Light tick for selections, e.g. a quick-log category. */
  tap: () => void
  /** Confirmation, e.g. a refresh or save finishing. */
  success: () => void
}

/** One entry read from the device address book (Android only, F27). */
export type PhoneContact = {
  name: string
  phone: string | null
}

/** One raw SMS message read from the Android inbox (Android only, F51). */
export type DeviceSmsMessage = {
  id: string
  address: string
  body: string
  /** Epoch milliseconds when the SMS was received. */
  date: number
}

/** Android SMS reader service (F51). Absent on web. */
export type SmsReader = {
  isAvailable: boolean
  hasPermission: () => Promise<boolean>
  requestPermission: () => Promise<boolean>
  readInboxSince: (sinceMs: number, limit?: number) => Promise<DeviceSmsMessage[]>
  listRecentSenders: (limit?: number) => Promise<string[]>
  hashSms: (input: string) => Promise<string>
}

/** One launchable Android app installed on the device (Android only, F51). */
export type InstalledApp = {
  packageName: string
  appName: string
}

/** One notification captured by SpendyNotificationListenerService (Android only, F51). */
export type DeviceAppNotification = {
  id: string
  packageName: string
  title: string
  body: string
  /** Epoch milliseconds when the notification was posted. */
  postedAt: number
}

/** Android NotificationListenerService bridge (F51). Absent on web. */
export type NotificationReader = {
  isAvailable: boolean
  hasPermission: () => Promise<boolean>
  isListenerConnected?: () => Promise<boolean | null>
  requestRebind?: () => Promise<boolean>
  openPermissionSettings: () => Promise<boolean>
  setWatchedPackages: (packages: string[]) => Promise<void>
  listInstalledApps: () => Promise<InstalledApp[]>
  readQueuedNotifications: (sinceMs: number, limit?: number) => Promise<DeviceAppNotification[]>
  hashNotification: (input: string) => Promise<string>
}

/** Raw FeliCa card scan result returned by SpendyNfcModule (Android only, F56). */
export type NfcScanResult = {
  idmHex: string
  blocksHex: string[]
}

/** Payload emitted when Android launches or resumes Spendy from a FeliCa card tap. */
export type NfcTapPayload =
  | { id: string; idmHex: string; blocksHex: string[]; scannedAtMs: number; error?: undefined }
  | { id: string; error: string; scannedAtMs: number; idmHex?: undefined; blocksHex?: undefined }

/** Android NFC card reader bridge for transit connectors (F56). Absent on web. */
export type NfcReader = {
  isAvailable: boolean
  isSupported: () => Promise<boolean>
  isEnabled: () => Promise<boolean>
  openSettings: () => Promise<boolean>
  scanRapidPassCard: (timeoutMs?: number) => Promise<NfcScanResult>
  cancelScan: () => void
  hashEntry: (input: string) => Promise<string>
  consumePendingTap?: () => NfcTapPayload | null
  subscribeCardTaps?: (listener: (payload: NfcTapPayload) => void) => () => void
}

/** Privacy-safe product analytics (PostHog). Never pass amounts, balances, or transaction notes. */
export type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>

export type Analytics = {
  capture: (event: string, properties?: AnalyticsProperties) => void
  screen?: (name: string, properties?: AnalyticsProperties) => void
  identify?: (userId: string, properties?: AnalyticsProperties) => void
  reset?: () => void
}

/** Platform glue each app supplies; shared screens never import platform SDKs directly. */
export type PlatformServices = {
  supabase: SpendyClient
  storage: DeviceStorage
  signInWithGoogle: () => Promise<GoogleSignInResult>
  /** Extra cleanup on sign out, e.g. forgetting the Google account on Android. */
  onSignOut?: () => Promise<void>
  /** Cryptographically random bytes, for client-generated uuid v7 ids. */
  randomBytes: (length: number) => Uint8Array
  /** Ledger store; defaults to Supabase (web). Android passes its offline store (F12). */
  ledger?: LedgerRepository
  haptics?: Haptics
  /** Checks whether address-book permission is already granted without prompting (Android only, F27). */
  hasPhoneContactsPermission?: () => Promise<boolean>
  /** Reads the device's address book after requesting permission (Android only, F27). */
  readPhoneContacts?: () => Promise<PhoneContact[]>
  /** Reads transactional SMS from the Android inbox (Android only, F51). */
  smsReader?: SmsReader
  /** Reads transactional app notifications on Android (Android only, F51). */
  notificationReader?: NotificationReader
  /** Reads NFC transit cards on Android (Android only, F56). */
  nfcReader?: NfcReader
  /** Downloads (web) or opens the share sheet (Android) for an exported file (F30). */
  exportFile?: (filename: string, content: string, mimeType: string) => Promise<void>
  /** Product analytics (PostHog). Optional; falls back to no-ops. */
  analytics?: Analytics
  /**
   * Base URL of apps/web for its route handlers (AI, proxies). Web leaves it out (same origin);
   * Android passes EXPO_PUBLIC_API_URL.
   */
  apiUrl?: string
}

/** Services after SpendyProvider fills in defaults. */
export type ResolvedServices = PlatformServices & { ledger: LedgerRepository }

export const ServicesContext = createContext<ResolvedServices | null>(null)

export function useServices() {
  const services = useContext(ServicesContext)
  if (!services) throw new Error('useServices must be used inside <SpendyProvider>')
  return services
}

export function useSupabase() {
  return useServices().supabase
}

export function useLedger() {
  return useServices().ledger
}

const NO_HAPTICS: Haptics = { tap: () => undefined, success: () => undefined }
const NO_ANALYTICS: Analytics = { capture: () => undefined }

/** The platform's haptics, or no-ops where there are none (web). */
export function useHaptics(): Haptics {
  return useServices().haptics ?? NO_HAPTICS
}

/** Product analytics (PostHog), or a safe no-op fallback. */
export function useAnalytics(): Analytics {
  return useServices().analytics ?? NO_ANALYTICS
}
