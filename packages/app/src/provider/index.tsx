import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { SessionProvider } from '../features/auth/session'
import { SelectedMonthProvider } from '../features/month/hooks'
import { ThemeProvider } from '../features/theme/theme'
import { ServicesContext, type PlatformServices } from './services'

type SpendyProviderProps = PlatformServices & { children: ReactNode }

/** Everything shared screens need. Each app mounts it once at its root with its own glue. */
export function SpendyProvider({ children, ...services }: SpendyProviderProps) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }),
  )
  const [platform] = useState(services)

  return (
    <QueryClientProvider client={queryClient}>
      <ServicesContext.Provider value={platform}>
        <SessionProvider>
          <ThemeProvider>
            <SelectedMonthProvider>
              <SafeAreaProvider>{children}</SafeAreaProvider>
            </SelectedMonthProvider>
          </ThemeProvider>
        </SessionProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>
  )
}

export { useServices, useSupabase } from './services'
export type { DeviceStorage, GoogleSignInResult, PlatformServices } from './services'
