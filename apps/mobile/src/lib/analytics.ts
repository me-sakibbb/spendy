import type { Analytics, AnalyticsProperties } from '@spendy/app'
import Constants from 'expo-constants'
import Storage from 'expo-sqlite/kv-store'
import { Platform } from 'react-native'

const DISTINCT_ID_KEY = 'spendy.posthog.distinctId'
const DEFAULT_HOST = 'https://us.i.posthog.com'

const projectToken = process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN ?? ''
const host = (process.env.EXPO_PUBLIC_POSTHOG_HOST ?? DEFAULT_HOST).replace(/\/+$/, '')

let currentDistinctId: string | null = null
let anonDistinctId: string | null = null

function randomAnonId() {
  return `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

async function getDistinctId(): Promise<string> {
  if (currentDistinctId) return currentDistinctId
  if (anonDistinctId) return anonDistinctId
  try {
    const stored = await Storage.getItemAsync(DISTINCT_ID_KEY)
    if (stored) {
      anonDistinctId = stored
      return stored
    }
    const created = randomAnonId()
    anonDistinctId = created
    await Storage.setItemAsync(DISTINCT_ID_KEY, created)
    return created
  } catch {
    anonDistinctId = randomAnonId()
    return anonDistinctId
  }
}

function sendCapture(event: string, properties?: AnalyticsProperties, explicitDistinctId?: string) {
  if (!projectToken) return
  void (async () => {
    try {
      const distinctId = explicitDistinctId ?? (await getDistinctId())
      await fetch(`${host}/capture/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          api_key: projectToken,
          event,
          distinct_id: distinctId,
          properties: {
            $lib: 'spendy-mobile',
            platform: Platform.OS,
            app_version: Constants.expoConfig?.version ?? 'unknown',
            ...properties,
          },
          timestamp: new Date().toISOString(),
        }),
      })
    } catch {
      // Analytics is best-effort; never disrupt the app.
    }
  })()
}

/**
 * Pure-JS PostHog HTTP client for Android (zero native modules, ships via EAS OTA).
 * Uses EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN and EXPO_PUBLIC_POSTHOG_HOST.
 */
export const mobileAnalytics: Analytics = {
  capture(event, properties) {
    sendCapture(event, properties)
  },
  screen(name, properties) {
    sendCapture('$screen', { $screen_name: name, ...properties })
  },
  identify(userId, properties) {
    const prevAnon = anonDistinctId
    currentDistinctId = userId
    sendCapture(
      '$identify',
      {
        ...(prevAnon && prevAnon !== userId ? { $anon_distinct_id: prevAnon } : {}),
        ...(properties ? { $set: properties as unknown as string } : {}),
      },
      userId,
    )
  },
  reset() {
    currentDistinctId = null
    anonDistinctId = randomAnonId()
    void Storage.setItemAsync(DISTINCT_ID_KEY, anonDistinctId).catch(() => undefined)
  },
}
