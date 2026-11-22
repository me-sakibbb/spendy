import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Platform } from 'react-native'
import { SafeAreaProvider, type Metrics } from 'react-native-safe-area-context'

import { createSupabaseLedger } from '../data/supabase-ledger'
import { ActivityFiltersProvider } from '../features/activity/filters'
import { SessionProvider } from '../features/auth/session'
import { SelectedMonthProvider } from '../features/month/hooks'
import { ThemeProvider } from '../features/theme/theme'
import { ToastProvider } from '../features/toast/toast'
import { ServicesContext, type PlatformServices } from './services'

/**
 * Without initialMetrics, SafeAreaProvider renders null until onLayout fires, which drops the
 * entire route tree during Next.js SSR and triggers instant-navigation validation errors.
 */
const WEB_SAFE_AREA_METRICS: Metrics = {
  frame: { x: 0, y: 0, width: 0, height: 0 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
}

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
                <SafeAreaProvider
                  initialMetrics={Platform.OS === 'web' ? WEB_SAFE_AREA_METRICS : undefined}
                >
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
export type {
  DeviceStorage,
  GoogleSignInResult,
  Haptics,
  PhoneContact,
  PlatformServices,
} from './services'
export type { LedgerRepository } from '../data/ledger'
