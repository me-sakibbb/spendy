import {
  computeIdleSenderCatchupMs,
  convertMinor,
  convertMinorInverse,
  convertOneToOneMinor,
  fallbackCategory,
  isLikelyOtpOrNonTransactional,
  isUsdStablecoinPair,
  normalizePackageName,
  normalizeSmsSender,
  noteKeywords,
  notificationDedupeInput,
  parseSmsRegex,
  readSmsInboxPaginated,
  senderScanSinceMs,
  smsDedupeInput,
  smsSenderMatches,
  uuidv7,
  type ActivityKind,
  type EntryKind,
  type FiatCurrency,
  type ParsedSmsTransaction,
  type SmsImportSourceType,
  type SmsParseMode,
  type SmsParseResponse,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

import type {
  NotificationApp,
  NotificationAppDraft,
  SmsImport,
  SmsImportDraft,
  SmsSender,
  SmsSenderDraft,
} from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import {
  useHaptics,
  useLedger,
  useServices,
  useSupabase,
  type DeviceAppNotification,
} from '../../provider/services'
import { useAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories } from '../categories/hooks'
import { useProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'

export function useSmsSenders() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.smsSenders(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listSmsSenders(),
  })
}

export function useUpsertSmsSender() {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async (input: {
      existing?: SmsSender
      senderAddress: string
      accountId: string
      label: string | null
      enabled?: boolean
    }) => {
      const nowMs = Date.now()
      const nowIso = new Date(nowMs).toISOString()
      const draft: SmsSenderDraft = {
        id: input.existing?.id ?? uuidv7(randomBytes(10)),
        senderAddress: input.senderAddress.trim(),
        normalizedAddress: normalizeSmsSender(input.senderAddress),
        accountId: input.accountId,
        label: input.label?.trim() || null,
        enabled: input.enabled ?? input.existing?.enabled ?? true,
        // Initialize watermark to now on first setup so pre-existing historical SMS are not read.
        watermarkMs: input.existing?.watermarkMs ?? nowMs,
        updatedAt: nowIso,
      }
      await ledger.upsertSmsSender(draft)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useToggleSmsSender() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async ({ sender, enabled }: { sender: SmsSender; enabled: boolean }) => {
      const nowMs = Date.now()
      await ledger.upsertSmsSender({
        id: sender.id,
        senderAddress: sender.senderAddress,
        normalizedAddress: sender.normalizedAddress,
        accountId: sender.accountId,
        label: sender.label,
        enabled,
        // When re-enabling, advance watermark to now so disabled-period backlog isn't flooded.
        watermarkMs: enabled ? Math.max(sender.watermarkMs, nowMs) : sender.watermarkMs,
        updatedAt: new Date(nowMs).toISOString(),
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useDeleteSmsSender() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: (id: string) => ledger.deleteSmsSender(id, new Date().toISOString()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useNotificationApps() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.notificationApps(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listNotificationApps(),
  })
}

function syncWatchedPackagesCache(
  notificationReader: ReturnType<typeof useServices>['notificationReader'],
  smsMode: string | undefined,
  cachedApps: readonly NotificationApp[],
  override?: { id: string; packageName: string; enabled: boolean; deleted?: boolean },
) {
  if (!notificationReader?.isAvailable || smsMode === 'off') return
  const byId = new Map<string, { packageName: string; enabled: boolean }>()
  for (const app of cachedApps) {
    byId.set(app.id, { packageName: app.packageName, enabled: app.enabled })
  }
  if (override) {
    if (override.deleted) {
      byId.delete(override.id)
    } else {
      byId.set(override.id, { packageName: override.packageName, enabled: override.enabled })
    }
  }
  const packages = Array.from(byId.values())
    .filter((a) => a.enabled)
    .map((a) => a.packageName)
  void notificationReader.setWatchedPackages(packages).catch(() => {})
}

export function useUpsertNotificationApp() {
  const ledger = useLedger()
  const { randomBytes, notificationReader } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const profile = useProfile().data
  const toast = useToast()

  return useMutation({
    mutationFn: async (input: {
      existing?: NotificationApp
      packageName: string
      appName: string
      accountId: string
      label: string | null
      enabled?: boolean
    }) => {
      const nowMs = Date.now()
      const nowIso = new Date(nowMs).toISOString()
      const draft: NotificationAppDraft = {
        id: input.existing?.id ?? uuidv7(randomBytes(10)),
        packageName: normalizePackageName(input.packageName),
        appName: input.appName.trim(),
        accountId: input.accountId,
        label: input.label?.trim() || null,
        enabled: input.enabled ?? input.existing?.enabled ?? true,
        // Initialize watermark to now on first setup so older notifications are not imported.
        watermarkMs: input.existing?.watermarkMs ?? nowMs,
        updatedAt: nowIso,
      }
      await ledger.upsertNotificationApp(draft)
      return draft
    },
    onSuccess: (draft) => {
      const cached =
        queryClient.getQueryData<NotificationApp[]>(queryKeys.notificationApps(userId)) ?? []
      syncWatchedPackagesCache(notificationReader, profile?.sms_parse_mode, cached, {
        id: draft.id,
        packageName: draft.packageName,
        enabled: draft.enabled,
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationApps(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useToggleNotificationApp() {
  const ledger = useLedger()
  const { notificationReader } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const profile = useProfile().data
  const toast = useToast()

  return useMutation({
    mutationFn: async ({ app, enabled }: { app: NotificationApp; enabled: boolean }) => {
      const nowMs = Date.now()
      await ledger.upsertNotificationApp({
        id: app.id,
        packageName: app.packageName,
        appName: app.appName,
        accountId: app.accountId,
        label: app.label,
        enabled,
        watermarkMs: enabled ? Math.max(app.watermarkMs, nowMs) : app.watermarkMs,
        updatedAt: new Date(nowMs).toISOString(),
      })
      return { id: app.id, packageName: app.packageName, enabled }
    },
    onSuccess: (updated) => {
      const cached =
        queryClient.getQueryData<NotificationApp[]>(queryKeys.notificationApps(userId)) ?? []
      syncWatchedPackagesCache(notificationReader, profile?.sms_parse_mode, cached, updated)
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationApps(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useDeleteNotificationApp() {
  const ledger = useLedger()
  const { notificationReader } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const profile = useProfile().data
  const toast = useToast()

  return useMutation({
    mutationFn: async (id: string) => {
      await ledger.deleteNotificationApp(id, new Date().toISOString())
      return id
    },
    onSuccess: (id) => {
      const cached =
        queryClient.getQueryData<NotificationApp[]>(queryKeys.notificationApps(userId)) ?? []
      syncWatchedPackagesCache(notificationReader, profile?.sms_parse_mode, cached, {
        id,
        packageName: '',
        enabled: false,
        deleted: true,
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationApps(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function usePendingSmsImports() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.smsImportsPending(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listPendingSmsImports(),
  })
}

export function useDismissSmsImport() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: (id: string) => ledger.dismissSmsImport(id, new Date().toISOString()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export type ConfirmSmsInput = {
  item: SmsImport
  kind: ActivityKind
  accountId: string
  accountAsset?: string
  accountScale?: number
  peerAccountId: string | null
  peerAsset?: string
  peerScale?: number
  amount: bigint
  fee: bigint
  title: string
  categoryId: string | null
  occurredAt: string
}

export function useConfirmSmsImport() {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async (input: ConfirmSmsInput) => {
      const nowIso = new Date().toISOString()

      if (input.kind === 'transfer') {
        if (!input.peerAccountId || input.peerAccountId === input.accountId) {
          throw new Error('Pick both From and To accounts for a transfer')
        }
        const isOut = input.item.transferDirection !== 'in'
        const fromAccountId = isOut ? input.accountId : input.peerAccountId
        const toAccountId = isOut ? input.peerAccountId : input.accountId
        const fromAsset = isOut ? input.accountAsset : input.peerAsset
        const toAsset = isOut ? input.peerAsset : input.accountAsset
        const fromScale = (isOut ? input.accountScale : input.peerScale) ?? 2
        const toScale = (isOut ? input.peerScale : input.accountScale) ?? 2
        const receivedAmount =
          fromAsset && toAsset && isUsdStablecoinPair(fromAsset, toAsset)
            ? convertOneToOneMinor(input.amount, fromScale, toScale)
            : input.amount
        const groupId = uuidv7(randomBytes(10))

        await ledger.saveTransfer({
          groupId,
          outId: uuidv7(randomBytes(10)),
          inId: uuidv7(randomBytes(10)),
          feeId: uuidv7(randomBytes(10)),
          fromAccountId,
          fromAsset,
          toAccountId,
          toAsset,
          amount: input.amount,
          receivedAmount,
          fee: input.fee,
          feeNote:
            input.fee > 0n
              ? input.item.sourceType === 'notification'
                ? 'App fee'
                : 'SMS fee'
              : null,
          occurredAt: input.occurredAt,
          note: input.title.trim(),
          source: 'sms',
          updatedAt: nowIso,
        })
        await ledger.markSmsImportConfirmed(input.item.id, groupId, nowIso)
        return
      }

      if (!input.categoryId) {
        throw new Error('Pick a category')
      }
      const txId = uuidv7(randomBytes(10))
      const entryKind: EntryKind = input.kind
      await ledger.saveTransaction({
        id: txId,
        kind: entryKind,
        accountId: input.accountId,
        asset: input.accountAsset,
        amount: input.amount,
        fee: input.fee,
        feeId: input.fee > 0n ? uuidv7(randomBytes(10)) : undefined,
        categoryId: input.categoryId,
        occurredAt: input.occurredAt,
        note:
          input.title.trim() ||
          (input.item.sourceType === 'notification' ? 'App Transaction' : 'SMS Transaction'),
        tags: [],
        rateToBase: null,
        source: 'sms',
        updatedAt: nowIso,
      })

      // Learn from manual category corrections (F15).
      if (input.categoryId !== input.item.categoryId) {
        const keywords = noteKeywords(input.title)
        if (keywords.length > 0) {
          void ledger.learnCategoryRules(keywords, input.categoryId, nowIso).catch(() => {})
        }
      }

      await ledger.markSmsImportConfirmed(input.item.id, txId, nowIso)
    },
    onSuccess: () => {
      haptics.success()
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.budgetsAll(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.quickAddDefaults(userId) })
      toast.show({ message: 'Transaction confirmed' })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

const AI_PARSE_TIMEOUT_MS = 20_000
const IMPORT_FLUSH_BATCH_SIZE = 10

// Module-level coordination across multiple mounted `useSmsScanner()` instances (Home & Settings).
let scanInFlight = false
let queuedScan: { interactive: boolean } | null = null

async function callAiParseSms({
  apiUrl,
  accessToken,
  sender,
  body,
  accountName,
  accountAsset,
  source = 'sms',
}: {
  apiUrl: string
  accessToken: string
  sender: string
  body: string
  accountName: string
  accountAsset: FiatCurrency
  source?: SmsImportSourceType
}): Promise<ParsedSmsTransaction | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), AI_PARSE_TIMEOUT_MS)
  try {
    const response = await fetch(`${apiUrl}/api/ai/parse-sms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ sender, body, accountName, accountAsset, source }),
      signal: controller.signal,
    })
    if (!response.ok) return null
    const data = (await response.json()) as SmsParseResponse
    if (data.status !== 'ok') return null
    if (!data.result.isTransactional) return { isTransactional: false }
    return {
      isTransactional: true,
      kind: data.result.kind,
      transferDirection: data.result.transferDirection,
      amount: BigInt(data.result.amount),
      fee: BigInt(data.result.fee),
      asset: data.result.asset,
      title: data.result.title,
      categoryId: data.result.categoryId,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

export type ScanSummary = {
  found: number
  ignored: number
  scannedAt: number
}

function convertParsedToAccountAsset(
  parsed: ParsedSmsTransaction,
  accountAsset: FiatCurrency,
  usdBdt: string | null | undefined,
  isRedotPay = false,
): ParsedSmsTransaction {
  if (!parsed.isTransactional || parsed.asset === accountAsset || !usdBdt) {
    return parsed
  }
  if (parsed.asset === 'BDT' && accountAsset === 'USD') {
    const convertedAmount = convertMinorInverse(parsed.amount, 2, usdBdt, 2)
    if (convertedAmount <= 0n) return parsed
    const baseFee = parsed.fee > 0n ? convertMinorInverse(parsed.fee, 2, usdBdt, 2) : 0n
    const fee =
      isRedotPay && baseFee === 0n ? convertMinor(convertedAmount, 2, '0.022', 2) : baseFee
    return {
      ...parsed,
      asset: 'USD',
      amount: convertedAmount,
      fee,
    }
  }
  if (parsed.asset === 'USD' && accountAsset === 'BDT') {
    const convertedAmount = convertMinor(parsed.amount, 2, usdBdt, 2)
    if (convertedAmount <= 0n) return parsed
    return {
      ...parsed,
      asset: 'BDT',
      amount: convertedAmount,
      fee: parsed.fee > 0n ? convertMinor(parsed.fee, 2, usdBdt, 2) : 0n,
    }
  }
  return parsed
}

/**
 * Scans the Android SMS inbox and queued app notifications for new transactions.
 * Runs automatically on app open / foreground (when enabled) and exposes `scanNow()`.
 */
export function useSmsScanner() {
  const { smsReader, notificationReader, apiUrl, randomBytes } = useServices()
  const supabase = useSupabase()
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const session = useSession().session
  const userId = session?.user.id
  const accessToken = session?.access_token
  const profileQuery = useProfile()
  const profile = profileQuery.data
  const sendersQuery = useSmsSenders()
  const appsQuery = useNotificationApps()
  const accountsQuery = useAccounts()
  const rates = useRates().data
  const categoriesQuery = useCategories()
  const toast = useToast()

  const [isScanning, setIsScanning] = useState(false)
  const [lastSummary, setLastSummary] = useState<ScanSummary | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const cloudAiEnabled = Boolean(profile?.cloud_ai_enabled)
  const queriesReady =
    profileQuery.isSuccess &&
    sendersQuery.isSuccess &&
    appsQuery.isSuccess &&
    accountsQuery.isSuccess &&
    categoriesQuery.isSuccess

  const enabledSenders = useMemo(
    () => (sendersQuery.data ?? []).filter((s) => s.enabled),
    [sendersQuery.data],
  )
  const enabledApps = useMemo(
    () => (appsQuery.data ?? []).filter((a) => a.enabled),
    [appsQuery.data],
  )

  // Keep the native Android NotificationListenerService allow-list synced once profile & apps load.
  useEffect(() => {
    if (!notificationReader?.isAvailable || !profileQuery.isSuccess || !appsQuery.isSuccess) return
    const packages = smsMode === 'off' ? [] : enabledApps.map((a) => a.packageName)
    void notificationReader.setWatchedPackages(packages).catch(() => {})
  }, [notificationReader, profileQuery.isSuccess, appsQuery.isSuccess, smsMode, enabledApps])

  const runScanRef = useRef<(interactive: boolean) => Promise<void>>(async () => {})

  const runScan = useCallback(
    async (interactive: boolean) => {
      const hasAnyReader = Boolean(smsReader?.isAvailable || notificationReader?.isAvailable)
      if (!hasAnyReader || !userId) return
      if (!interactive && !queriesReady) return
      if (scanInFlight) {
        queuedScan = { interactive: Boolean(queuedScan?.interactive || interactive) }
        return
      }
      if (smsMode === 'off') {
        if (interactive) toast.show({ message: 'Turn on Smart AI or Private mode first.' })
        return
      }
      if (enabledSenders.length === 0 && enabledApps.length === 0) {
        if (interactive) {
          toast.show({ message: 'Add an enabled SMS sender or watched app first.' })
        }
        return
      }

      scanInFlight = true
      setIsScanning(true)
      setLastError(null)
      const scanStartedAtMs = Date.now()
      try {
        const accounts = accountsQuery.data ?? []
        const categories = categoriesQuery.data?.all ?? []
        const accountById = new Map<string, Account>(accounts.map((a) => [a.id, a]))
        const defaultCashAccount = accounts.find((a) => !a.archived && a.type === 'cash') ?? null

        // Pull a fresh session token so foreground resume scans don't use an expired JWT.
        const liveToken =
          (await supabase.auth.getSession().catch(() => null))?.data.session?.access_token ??
          accessToken
        const canUseAi =
          smsMode === 'ai' && cloudAiEnabled && Boolean(liveToken) && apiUrl !== undefined

        type CandidateMessage = {
          sourceType: SmsImportSourceType
          senderId: string | null
          notificationAppId: string | null
          senderAddress: string
          accountId: string
          androidId: string
          receivedAtMs: number
          body: string
          hash: string
        }

        const candidates: CandidateMessage[] = []
        const maxDateBySender = new Map<string, number>()
        const maxDateByApp = new Map<string, number>()
        let notifPermissionMissing = false
        let beforeSetupCount = 0
        let smsScanSucceeded = false
        let smsReachedEnd = false
        let smsLastDateMs: number | null = null
        let smsMinSinceMs = scanStartedAtMs
        let smsReadError: string | null = null
        let notifReadError: string | null = null

        // 1. Scan SMS inbox across pages (isolated so SMS failures don't block notifications)
        if (smsReader?.isAvailable && enabledSenders.length > 0) {
          try {
            let smsPermitted = await smsReader.hasPermission()
            if (!smsPermitted && interactive) {
              smsPermitted = await smsReader.requestPermission()
            }
            if (smsPermitted) {
              const senderSinceMsById = new Map(
                enabledSenders.map((s) => [s.id, senderScanSinceMs(s)]),
              )
              smsMinSinceMs = Math.min(...senderSinceMsById.values())
              const smsPageResult = await readSmsInboxPaginated(
                (since, limit) => smsReader.readInboxSince(since, limit),
                smsMinSinceMs,
              )
              smsScanSucceeded = true
              smsReachedEnd = smsPageResult.reachedEnd
              smsLastDateMs = smsPageResult.lastDateMs

              for (const msg of smsPageResult.messages) {
                const sender = enabledSenders.find((s) =>
                  smsSenderMatches(msg.address, s.normalizedAddress),
                )
                if (!sender) continue
                const sinceMs = senderSinceMsById.get(sender.id) ?? sender.watermarkMs
                if (msg.date < sinceMs) continue
                const hash = await smsReader.hashSms(
                  smsDedupeInput(sender.normalizedAddress, msg.date, msg.body),
                )
                candidates.push({
                  sourceType: 'sms',
                  senderId: sender.id,
                  notificationAppId: null,
                  senderAddress: msg.address,
                  accountId: sender.accountId,
                  androidId: msg.id,
                  receivedAtMs: msg.date,
                  body: msg.body,
                  hash,
                })
              }
            } else if (interactive && enabledApps.length === 0) {
              toast.show({ message: 'SMS permission is required to scan.' })
            }
          } catch (err) {
            smsReadError = errorMessage(err)
          }
        }

        // 2. Scan queued Android app notifications (isolated so failures don't block SMS)
        if (notificationReader?.isAvailable && enabledApps.length > 0) {
          try {
            const notifPermitted = await notificationReader.hasPermission()
            if (notifPermitted) {
              await notificationReader
                .setWatchedPackages(enabledApps.map((a) => a.packageName))
                .catch(() => {})
              await notificationReader.requestRebind?.().catch(() => {})
              const rawNotifs = await notificationReader.readQueuedNotifications(0, 200)
              const appByPkg = new Map<string, NotificationApp>(
                enabledApps.map((a) => [normalizePackageName(a.packageName), a]),
              )
              for (const notif of rawNotifs) {
                const app = appByPkg.get(normalizePackageName(notif.packageName))
                if (!app) continue
                const createdMs =
                  Math.min(Date.parse(app.createdAt) || app.watermarkMs, app.watermarkMs) - 5_000
                if (notif.postedAt < createdMs) {
                  beforeSetupCount++
                  continue
                }
                const hash = await notificationReader.hashNotification(
                  notificationDedupeInput(app.packageName, notif.postedAt, notif.body),
                )
                candidates.push({
                  sourceType: 'notification',
                  senderId: null,
                  notificationAppId: app.id,
                  senderAddress: app.appName,
                  accountId: app.accountId,
                  androidId: notif.id,
                  receivedAtMs: notif.postedAt,
                  body: notif.body,
                  hash,
                })
              }
            } else {
              notifPermissionMissing = true
            }
          } catch (err) {
            notifReadError = errorMessage(err)
          }
        }

        const seenHashes = new Set<string>()
        const uniqueCandidates: CandidateMessage[] = []
        for (const c of candidates) {
          if (seenHashes.has(c.hash)) continue
          seenHashes.add(c.hash)
          uniqueCandidates.push(c)
        }

        const flushIdleSenderWatermarks = async (): Promise<boolean> => {
          if (!smsScanSucceeded) return false
          const updateIso = new Date().toISOString()
          let updatedAny = false
          for (const sender of enabledSenders) {
            const currentWm = Math.max(sender.watermarkMs, maxDateBySender.get(sender.id) ?? 0)
            const catchup = computeIdleSenderCatchupMs({
              currentWatermarkMs: currentWm,
              scanStartedAtMs,
              reachedInboxEnd: smsReachedEnd,
              lastScannedSmsDateMs: smsLastDateMs,
              minSinceMs: smsMinSinceMs,
            })
            if (catchup !== null) {
              await ledger.updateSmsSenderWatermark(sender.id, catchup, updateIso)
              maxDateBySender.set(sender.id, catchup)
              updatedAny = true
            }
          }
          return updatedAny
        }

        const partialError = [smsReadError, notifReadError].filter(Boolean).join(' · ') || null

        if (uniqueCandidates.length === 0) {
          const advancedIdle = await flushIdleSenderWatermarks()
          if (advancedIdle) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
          }
          setLastSummary({ found: 0, ignored: 0, scannedAt: Date.now() })
          if (partialError) {
            setLastError(partialError)
            if (interactive) toast.show({ message: partialError })
          } else if (interactive) {
            toast.show({
              message: notifPermissionMissing
                ? 'Enable Notification Access in Settings to scan app alerts.'
                : beforeSetupCount > 0
                  ? `No new transactions (${beforeSetupCount} from before setup)`
                  : 'No new transactions found',
            })
          }
          return
        }

        const existingHashes = new Set(
          await ledger.findExistingSmsHashes(uniqueCandidates.map((c) => c.hash)),
        )
        const fresh = uniqueCandidates.filter((c) => !existingHashes.has(c.hash))
        const alreadySeenCount = uniqueCandidates.length - fresh.length

        let pendingDrafts: SmsImportDraft[] = []
        let batchMaxDateBySender = new Map<string, number>()
        let batchMaxDateByApp = new Map<string, number>()
        let foundCount = 0
        let ignoredCount = 0
        let insertedAnyPending = false
        let updatedAnySenderWm = false
        let updatedAnyAppWm = false
        const nowIso = new Date().toISOString()

        const flushDraftBatch = async () => {
          if (pendingDrafts.length === 0) return
          const draftsToInsert = pendingDrafts
          const senderWms = batchMaxDateBySender
          const appWms = batchMaxDateByApp
          pendingDrafts = []
          batchMaxDateBySender = new Map()
          batchMaxDateByApp = new Map()

          await ledger.insertSmsImports(draftsToInsert)
          if (draftsToInsert.some((d) => d.status === 'pending')) {
            insertedAnyPending = true
            void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
          }

          for (const [senderId, maxDate] of senderWms) {
            const prev = maxDateBySender.get(senderId) ?? 0
            if (maxDate > prev) {
              await ledger.updateSmsSenderWatermark(senderId, maxDate, nowIso)
              maxDateBySender.set(senderId, maxDate)
              updatedAnySenderWm = true
            }
          }
          for (const [appId, maxDate] of appWms) {
            const prev = maxDateByApp.get(appId) ?? 0
            if (maxDate > prev) {
              await ledger.updateNotificationAppWatermark(appId, maxDate, nowIso)
              maxDateByApp.set(appId, maxDate)
              updatedAnyAppWm = true
            }
          }
        }

        for (const item of fresh) {
          if (item.sourceType === 'sms' && item.senderId) {
            const prevMax = batchMaxDateBySender.get(item.senderId) ?? 0
            if (item.receivedAtMs > prevMax) {
              batchMaxDateBySender.set(item.senderId, item.receivedAtMs)
            }
          } else if (item.sourceType === 'notification' && item.notificationAppId) {
            const prevMax = batchMaxDateByApp.get(item.notificationAppId) ?? 0
            if (item.receivedAtMs > prevMax) {
              batchMaxDateByApp.set(item.notificationAppId, item.receivedAtMs)
            }
          }

          const account = accountById.get(item.accountId)
          const defaultAsset: FiatCurrency =
            account?.asset === 'USD' || account?.type === 'crypto_exchange' ? 'USD' : 'BDT'

          if (!canUseAi && isLikelyOtpOrNonTransactional(item.body)) {
            ignoredCount++
            pendingDrafts.push({
              id: uuidv7(randomBytes(10)),
              sourceType: item.sourceType,
              senderId: item.senderId,
              notificationAppId: item.notificationAppId,
              senderAddress: item.senderAddress,
              smsHash: item.hash,
              androidSmsId: item.androidId,
              receivedAt: new Date(item.receivedAtMs).toISOString(),
              rawBody: null, // Never store OTPs or non-transactional bodies.
              status: 'ignored',
              kind: null,
              transferDirection: null,
              accountId: null,
              peerAccountId: null,
              asset: null,
              amount: null,
              fee: 0n,
              title: null,
              categoryId: null,
              parseMethod: 'none',
              updatedAt: nowIso,
            })
            if (pendingDrafts.length >= IMPORT_FLUSH_BATCH_SIZE) {
              await flushDraftBatch()
            }
            continue
          }

          let parsed: ParsedSmsTransaction | null = null
          let parseMethod: 'ai' | 'regex' = 'regex'

          if (canUseAi) {
            parsed = await callAiParseSms({
              apiUrl,
              accessToken: liveToken!,
              sender: item.senderAddress,
              body: item.body,
              accountName: account?.name ?? item.senderAddress,
              accountAsset: defaultAsset,
              source: item.sourceType,
            })
            if (parsed) parseMethod = 'ai'
          }

          if (!parsed) {
            parsed = parseSmsRegex({
              sender: item.senderAddress,
              body: item.body,
              defaultAsset,
            })
            parseMethod = 'regex'
          }

          if (!parsed.isTransactional) {
            ignoredCount++
            pendingDrafts.push({
              id: uuidv7(randomBytes(10)),
              sourceType: item.sourceType,
              senderId: item.senderId,
              notificationAppId: item.notificationAppId,
              senderAddress: item.senderAddress,
              smsHash: item.hash,
              androidSmsId: item.androidId,
              receivedAt: new Date(item.receivedAtMs).toISOString(),
              rawBody: null,
              status: 'ignored',
              kind: null,
              transferDirection: null,
              accountId: null,
              peerAccountId: null,
              asset: null,
              amount: null,
              fee: 0n,
              title: null,
              categoryId: null,
              parseMethod,
              updatedAt: nowIso,
            })
            if (pendingDrafts.length >= IMPORT_FLUSH_BATCH_SIZE) {
              await flushDraftBatch()
            }
            continue
          }

          const isRedotPay =
            /redotpay/i.test(account?.name ?? '') || /redotpay/i.test(item.senderAddress)
          parsed = convertParsedToAccountAsset(parsed, defaultAsset, rates?.usdBdt, isRedotPay)
          if (!parsed.isTransactional) continue

          foundCount++
          const resolvedCategoryId =
            parsed.kind === 'transfer'
              ? null
              : (parsed.categoryId ?? fallbackCategory(categories, parsed.kind)?.id ?? null)

          const defaultPeerId =
            parsed.kind === 'transfer' &&
            defaultCashAccount &&
            defaultCashAccount.id !== item.accountId &&
            defaultCashAccount.asset === parsed.asset
              ? defaultCashAccount.id
              : null

          pendingDrafts.push({
            id: uuidv7(randomBytes(10)),
            sourceType: item.sourceType,
            senderId: item.senderId,
            notificationAppId: item.notificationAppId,
            senderAddress: item.senderAddress,
            smsHash: item.hash,
            androidSmsId: item.androidId,
            receivedAt: new Date(item.receivedAtMs).toISOString(),
            rawBody: item.body,
            status: 'pending',
            kind: parsed.kind,
            transferDirection: parsed.transferDirection,
            accountId: item.accountId,
            peerAccountId: defaultPeerId,
            asset: parsed.asset,
            amount: parsed.amount,
            fee: parsed.fee,
            title: parsed.title,
            categoryId: resolvedCategoryId,
            parseMethod,
            updatedAt: nowIso,
          })

          if (pendingDrafts.length >= IMPORT_FLUSH_BATCH_SIZE) {
            await flushDraftBatch()
          }
        }

        await flushDraftBatch()
        const advancedIdle = await flushIdleSenderWatermarks()
        if (advancedIdle) updatedAnySenderWm = true

        if (partialError) setLastError(partialError)
        setLastSummary({ found: foundCount, ignored: ignoredCount, scannedAt: Date.now() })
        if (insertedAnyPending) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
        }
        if (updatedAnySenderWm) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
        }
        if (updatedAnyAppWm) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.notificationApps(userId) })
        }
        if (interactive) {
          toast.show({
            message:
              foundCount > 0
                ? `Found ${foundCount} new transaction${foundCount === 1 ? '' : 's'}`
                : partialError
                  ? partialError
                  : notifPermissionMissing
                    ? 'Enable Notification Access in Settings to scan app alerts.'
                    : ignoredCount > 0
                      ? `No new transactions (${ignoredCount} alert${ignoredCount === 1 ? '' : 's'} ignored)`
                      : alreadySeenCount > 0
                        ? `No new transactions (${alreadySeenCount} already scanned)`
                        : beforeSetupCount > 0
                          ? `No new transactions (${beforeSetupCount} from before setup)`
                          : 'No new transactions found',
          })
        }
      } catch (err) {
        const message = errorMessage(err)
        setLastError(message)
        if (interactive) toast.show({ message })
      } finally {
        scanInFlight = false
        setIsScanning(false)
        if (queuedScan) {
          const next = queuedScan
          queuedScan = null
          void runScanRef.current(next.interactive)
        }
      }
    },
    [
      accessToken,
      accountsQuery.data,
      apiUrl,
      categoriesQuery.data?.all,
      cloudAiEnabled,
      enabledApps,
      enabledSenders,
      ledger,
      notificationReader,
      queriesReady,
      queryClient,
      randomBytes,
      rates?.usdBdt,
      smsMode,
      smsReader,
      supabase.auth,
      toast,
      userId,
    ],
  )

  runScanRef.current = runScan

  const importNotification = useCallback(
    async (notif: DeviceAppNotification) => {
      if (!notificationReader?.isAvailable || !userId) return
      try {
        const apps = appsQuery.data ?? []
        const app = apps.find(
          (a) => normalizePackageName(a.packageName) === normalizePackageName(notif.packageName),
        )
        if (!app) {
          toast.show({ message: 'Link this app to a Spendy account first.' })
          return
        }
        const accounts = accountsQuery.data ?? []
        const categories = categoriesQuery.data?.all ?? []
        const account = accounts.find((a) => a.id === app.accountId)
        const defaultCashAccount = accounts.find((a) => !a.archived && a.type === 'cash') ?? null
        const defaultAsset: FiatCurrency =
          account?.asset === 'USD' || account?.type === 'crypto_exchange' ? 'USD' : 'BDT'
        const canUseAi =
          smsMode === 'ai' && cloudAiEnabled && Boolean(accessToken) && apiUrl !== undefined

        let parsed: ParsedSmsTransaction | null = null
        let parseMethod: 'ai' | 'regex' = 'regex'

        if (canUseAi) {
          parsed = await callAiParseSms({
            apiUrl,
            accessToken: accessToken!,
            sender: app.appName,
            body: notif.body,
            accountName: account?.name ?? app.appName,
            accountAsset: defaultAsset,
            source: 'notification',
          })
          if (parsed) parseMethod = 'ai'
        }

        if (!parsed) {
          parsed = parseSmsRegex({
            sender: app.appName,
            body: notif.body,
            defaultAsset,
          })
          parseMethod = 'regex'
        }

        if (!parsed.isTransactional) {
          toast.show({ message: "This alert doesn't look like a transaction" })
          return
        }

        const isRedotPay = /redotpay/i.test(account?.name ?? '') || /redotpay/i.test(app.appName)
        parsed = convertParsedToAccountAsset(parsed, defaultAsset, rates?.usdBdt, isRedotPay)
        if (!parsed.isTransactional) {
          toast.show({ message: "This alert doesn't look like a transaction" })
          return
        }

        const nowIso = new Date().toISOString()
        const resolvedCategoryId =
          parsed.kind === 'transfer'
            ? null
            : (parsed.categoryId ?? fallbackCategory(categories, parsed.kind)?.id ?? null)
        const defaultPeerId =
          parsed.kind === 'transfer' &&
          defaultCashAccount &&
          defaultCashAccount.id !== app.accountId &&
          defaultCashAccount.asset === parsed.asset
            ? defaultCashAccount.id
            : null

        const baseHash = await notificationReader.hashNotification(
          notificationDedupeInput(app.packageName, notif.postedAt, notif.body),
        )
        const existing = await ledger.findExistingSmsHashes([baseHash])
        const smsHash =
          existing.length > 0
            ? await notificationReader.hashNotification(
                `${notificationDedupeInput(app.packageName, notif.postedAt, notif.body)}|manual|${Date.now()}`,
              )
            : baseHash

        await ledger.insertSmsImports([
          {
            id: uuidv7(randomBytes(10)),
            sourceType: 'notification',
            senderId: null,
            notificationAppId: app.id,
            senderAddress: app.appName,
            smsHash,
            androidSmsId: notif.id,
            receivedAt: new Date(notif.postedAt).toISOString(),
            rawBody: notif.body,
            status: 'pending',
            kind: parsed.kind,
            transferDirection: parsed.transferDirection,
            accountId: app.accountId,
            peerAccountId: defaultPeerId,
            asset: parsed.asset,
            amount: parsed.amount,
            fee: parsed.fee,
            title: parsed.title,
            categoryId: resolvedCategoryId,
            parseMethod,
            updatedAt: nowIso,
          },
        ])
        void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
        toast.show({ message: 'Added to pending transactions on Home' })
      } catch (err) {
        toast.show({ message: errorMessage(err) })
      }
    },
    [
      accessToken,
      accountsQuery.data,
      apiUrl,
      appsQuery.data,
      categoriesQuery.data?.all,
      cloudAiEnabled,
      ledger,
      notificationReader,
      queryClient,
      randomBytes,
      rates?.usdBdt,
      smsMode,
      toast,
      userId,
    ],
  )

  // Auto-scan once queries are ready and whenever returning to foreground.
  useEffect(() => {
    if (!queriesReady || !userId) return
    void runScanRef.current(false)
  }, [queriesReady, userId, smsMode, enabledSenders.length, enabledApps.length])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void runScanRef.current(false)
    })
    return () => sub.remove()
  }, [])

  return {
    isAvailable: Boolean(smsReader?.isAvailable || notificationReader?.isAvailable),
    isScanning,
    lastSummary,
    lastError,
    scanNow: () => runScan(true),
    scanBackground: () => runScan(false),
    importNotification,
  }
}
