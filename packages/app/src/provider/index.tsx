import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Platform } from 'react-native'
import { SafeAreaProvider, type Metrics } from 'react-native-safe-area-context'

import { createSupabaseLedger } from '../data/supabase-ledger'
import type { LedgerRepository } from '../data/ledger'
import { ActivityFiltersProvider } from '../features/activity/filters'
import { SessionProvider } from '../features/auth/session'
import { NfcTapProvider } from '../features/connectors/nfc-tap-context'
import { SelectedMonthProvider } from '../features/month/hooks'
import { ThemeProvider } from '../features/theme/theme'
import { ToastProvider } from '../features/toast/toast'
import { ServicesContext, type Analytics, type PlatformServices } from './services'

/**
 * Wraps ledger write methods to emit privacy-safe feature usage events (never amounts or notes).
 * Keeps feature tracking DRY across Web and Android in one place.
 */
function withAnalyticsLedger(ledger: LedgerRepository, analytics?: Analytics): LedgerRepository {
  if (!analytics) return ledger
  return {
    ...ledger,
    async saveTransaction(draft) {
      const ok = await ledger.saveTransaction(draft)
      if (ok) {
        analytics.capture('transaction_saved', {
          kind: draft.kind,
          source: draft.source,
          has_fee: Boolean(draft.fee && draft.fee > 0n),
          has_tags: draft.tags.length > 0,
        })
      }
      return ok
    },
    async saveTransfer(draft) {
      const ok = await ledger.saveTransfer(draft)
      if (ok) {
        analytics.capture('transfer_saved', {
          has_fee: draft.fee > 0n,
          source: draft.source,
        })
      }
      return ok
    },
    async saveTrade(draft) {
      const ok = await ledger.saveTrade(draft)
      if (ok) {
        analytics.capture('crypto_trade_saved', {
          from_asset: draft.fromAsset,
          to_asset: draft.toAsset,
          has_fee: draft.fee > 0n,
        })
      }
      return ok
    },
    async saveBudgets(month, drafts, updatedAt) {
      await ledger.saveBudgets(month, drafts, updatedAt)
      analytics.capture('budgets_saved', {
        count: drafts.length,
        source: drafts[0]?.source ?? 'manual',
      })
    },
    async saveBudgetItems(month, drafts, updatedAt) {
      await ledger.saveBudgetItems(month, drafts, updatedAt)
      analytics.capture('budget_items_saved', {
        count: drafts.length,
        source: drafts[0]?.source ?? 'manual',
      })
    },
    async saveLoan(draft) {
      const ok = await ledger.saveLoan(draft)
      if (ok) {
        analytics.capture('loan_saved', {
          direction: draft.direction,
          has_account: draft.accountId !== null,
          asset: draft.asset,
        })
      }
      return ok
    },
    async saveRepayment(draft) {
      const ok = await ledger.saveRepayment(draft)
      if (ok) {
        analytics.capture('loan_repayment_saved', {
          has_fee: Boolean(draft.fee && draft.fee > 0n),
        })
      }
      return ok
    },
    async saveRecurringRule(draft) {
      const ok = await ledger.saveRecurringRule(draft)
      if (ok) {
        analytics.capture('recurring_rule_saved', {
          kind: draft.kind,
          freq: draft.freq,
          mode: draft.mode,
        })
      }
      return ok
    },
    async confirmRecurringOccurrence(draft) {
      const ok = await ledger.confirmRecurringOccurrence(draft)
      if (ok) analytics.capture('recurring_confirmed')
      return ok
    },
    async createCategory(draft) {
      await ledger.createCategory(draft)
      analytics.capture('category_created', {
        kind: draft.kind,
        is_subcategory: draft.parentId !== null,
      })
    },
  }
}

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
    ledger: withAnalyticsLedger(
      services.ledger ?? createSupabaseLedger(services.supabase),
      services.analytics,
    ),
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
                  <ToastProvider>
                    <NfcTapProvider>{children}</NfcTapProvider>
                  </ToastProvider>
                </SafeAreaProvider>
              </ActivityFiltersProvider>
            </SelectedMonthProvider>
          </ThemeProvider>
        </SessionProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>
  )
}

export { useAnalytics, useHaptics, useLedger, useServices, useSupabase } from './services'
export type {
  Analytics,
  AnalyticsProperties,
  DeviceAppNotification,
  DeviceSmsMessage,
  DeviceStorage,
  GoogleSignInResult,
  Haptics,
  InstalledApp,
  NfcReader,
  NfcScanResult,
  NfcTapPayload,
  NotificationReader,
  PhoneContact,
  PlatformServices,
  SmsReader,
} from './services'
export type { LedgerRepository } from '../data/ledger'
