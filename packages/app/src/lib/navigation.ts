import { useRouter, type Href } from 'expo-router'
import { useMemo } from 'react'

/**
 * Shared navigation for screens and hooks. Android uses Expo Router; navigation.web.ts uses
 * the Next.js router. Paths come from ROUTES and exist in both apps.
 */
export function useAppRouter() {
  const router = useRouter()
  return useMemo(
    () => ({
      push: (href: string) => router.push(href as Href),
      replace: (href: string) => router.replace(href as Href),
    }),
    [router],
  )
}
