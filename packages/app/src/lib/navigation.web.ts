import { useParams, usePathname, useRouter } from 'next/navigation'
import { useMemo } from 'react'

/** Web side of useAppRouter (see navigation.ts). */
export function useAppRouter() {
  const router = useRouter()
  return useMemo(
    () => ({
      push: (href: string) => router.push(href),
      replace: (href: string) => router.replace(href),
      // A page opened directly has only its own history entry.
      back: (fallback: string) => {
        if (window.history.length > 1) router.back()
        else router.replace(fallback)
      },
    }),
    [router],
  )
}

/** Web side of useRouteParam (see navigation.ts). */
export function useRouteParam(name: string): string | undefined {
  const value = useParams()[name]
  return Array.isArray(value) ? value[0] : value
}

/** Web side of useCurrentPath (see navigation.ts). */
export function useCurrentPath() {
  return usePathname()
}
