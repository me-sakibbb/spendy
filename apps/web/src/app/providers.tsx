'use client'

import { SpendyProvider, type DeviceStorage, type GoogleSignInResult } from '@spendy/app'
import { useState, type ReactNode } from 'react'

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
    link.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/** Web glue for the shared app: cookie-backed Supabase client and Google via OAuth redirect. */
export function Providers({ children }: { children: ReactNode }) {
  const [supabase] = useState(createClient)

  async function signInWithGoogle(): Promise<GoogleSignInResult> {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
    if (error) throw error
    return 'redirecting'
  }

  return (
    <SpendyProvider
      supabase={supabase}
      storage={storage}
      signInWithGoogle={signInWithGoogle}
      randomBytes={randomBytes}
      exportFile={exportFile}
    >
      {children}
    </SpendyProvider>
  )
}
