'use client'

import {
  SpendyProvider,
  type Analytics,
  type DeviceStorage,
  type GoogleSignInResult,
} from '@spendy/app'
import posthog from 'posthog-js'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { createClient } from '@/lib/supabase/client'

/** localStorage behind the async DeviceStorage shape; throws (private mode) become misses. */
const storage: DeviceStorage = {
  getItem: async (key) => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: async (key, value) => {
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Storage unavailable: the draft lasts for this page view only.
    }
  },
  removeItem: async (key) => {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Nothing to remove.
    }
  },
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length))

/** Direct browser download for exported files (CSV, F30). */
async function exportFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    posthog.capture('data_exported', { file_format: mimeType })
    link.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

const webAnalytics: Analytics = {
  capture: (event, properties) => {
    posthog.capture(event, { ...properties, platform: 'web' })
  },
  screen: (name, properties) => {
    posthog.capture('$pageview', { screen_name: name, ...properties, platform: 'web' })
  },
  identify: (userId, properties) => {
    posthog.identify(userId, { ...properties, platform: 'web' })
  },
  reset: () => {
    posthog.reset()
  },
}

/** Web glue for the shared app: cookie-backed Supabase client and Google via OAuth redirect. */
export function Providers({ children }: { children: ReactNode }) {
  const [supabase] = useState(createClient)
  const identifiedUserId = useRef<string | null>(null)

  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (identifiedUserId.current) posthog.reset()
        identifiedUserId.current = null
        return
      }

      const user = session?.user
      if (!user || identifiedUserId.current === user.id) return

      if (identifiedUserId.current) posthog.reset()

      const properties: Record<string, string> = {}
      if (user.email) properties.email = user.email

      const displayName = user.user_metadata?.full_name ?? user.user_metadata?.name
      if (typeof displayName === 'string') properties.name = displayName

      posthog.identify(user.id, properties)
      identifiedUserId.current = user.id
    })

    return () => authListener.subscription.unsubscribe()
  }, [supabase])

  async function signInWithGoogle(): Promise<GoogleSignInResult> {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
    if (error) throw error
    posthog.capture('google_sign_in_started')
    return 'redirecting'
  }

  return (
    <SpendyProvider
      supabase={supabase}
      storage={storage}
      signInWithGoogle={signInWithGoogle}
      randomBytes={randomBytes}
      exportFile={exportFile}
      analytics={webAnalytics}
    >
      {children}
    </SpendyProvider>
  )
}
