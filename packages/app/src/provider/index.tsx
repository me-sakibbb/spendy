import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { createSupabaseLedger } from '../data/supabase-ledger'
import { ActivityFiltersProvider } from '../features/activity/filters'
import { SessionProvider } from '../features/auth/session'
import { SelectedMonthProvider } from '../features/month/hooks'
import { ThemeProvider } from '../features/theme/theme'
import { ToastProvider } from '../features/toast/toast'
import { ServicesContext, type PlatformServices } from './services'

type SpendyProviderProps = PlatformServices & { children: ReactNode }

/** Everything shared screens need. Each app mounts it once at its root with its own glue. */
export function SpendyProvider({ children, ...services }: SpendyProviderProps) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }),
  )
  const [platform] = useState(() => ({
    ...services,
    ledger: services.ledger ?? createSupabaseLedger(services.supabase),
  }))

  return (
    <QueryClientProvider client={queryClient}>
      <ServicesContext.Provider value={platform}>
        <SessionProvider>
          <ThemeProvider>
            <SelectedMonthProvider>
              <ActivityFiltersProvider>
                <SafeAreaProvider>
                  <ToastProvider>{children}</ToastProvider>
                </SafeAreaProvider>
              </ActivityFiltersProvider>
            </SelectedMonthProvider>
          </ThemeProvider>
        </SessionProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>
  )
}

export { useHaptics, useLedger, useServices, useSupabase } from './services'
export type { DeviceStorage, GoogleSignInResult, Haptics, PlatformServices } from './services'
export type { LedgerRepository } from '../data/ledger'
