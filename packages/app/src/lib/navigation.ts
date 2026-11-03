import { useLocalSearchParams, usePathname, useRouter, type Href } from 'expo-router'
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
      /** Goes back, or to `fallback` when there's nothing to go back to (e.g. a deep link). */
      back: (fallback: string) => {
        if (router.canGoBack()) router.back()
        else router.replace(fallback as Href)
      },
    }),
    [router],
  )
}

/** A dynamic route segment, e.g. `id` in /accounts/[id]. */
export function useRouteParam(name: string): string | undefined {
  const value = useLocalSearchParams()[name]
  return Array.isArray(value) ? value[0] : value
}

/** A query-string value of the current URL, e.g. `category` in /add?category=…. */
export function useSearchParam(name: string): string | undefined {
  return useRouteParam(name)
}

/** The current path, e.g. "/accounts". */
export function useCurrentPath() {
  return usePathname()
}
