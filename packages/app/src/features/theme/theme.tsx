import type { ThemePreference } from '@spendy/core'
import { colorScheme } from 'nativewind'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Platform, useColorScheme } from 'react-native'

import { usePreferencesDraft } from '../preferences-draft/hooks'
import { useProfile } from '../profile/hooks'

type ThemeState = {
  preference: ThemePreference
  /** Temporarily show a theme before it's saved (onboarding preview); null clears it. */
  setPreview: (theme: ThemePreference | null) => void
}

const ThemeContext = createContext<ThemeState | null>(null)

function useApplyColorScheme(preference: ThemePreference) {
  const system = useColorScheme()

  useEffect(() => {
    // Native follows the OS itself for 'system'. On web NativeWind's 'system' only drops the
    // `dark` class, so resolve it from the OS setting here.
    const resolved = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference
    colorScheme.set(Platform.OS === 'web' ? resolved : preference)
  }, [preference, system])
}

/**
 * Applies the theme to both platforms: an unsaved preview, else the profile's theme, else the
 * one picked on "Get started" before sign-up.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const saved = useProfile().data?.theme as ThemePreference | undefined
  const drafted = usePreferencesDraft().data?.preferences.theme
  const [preview, setPreview] = useState<ThemePreference | null>(null)
  const preference = preview ?? saved ?? drafted ?? 'system'

  useApplyColorScheme(preference)

  const value = useMemo(() => ({ preference, setPreview }), [preference])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const state = useContext(ThemeContext)
  if (!state) throw new Error('useTheme must be used inside <SpendyProvider>')
  return state
}
