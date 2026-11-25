import {
  fallbackCategory,
  isLikelyOtpOrNonTransactional,
  normalizeSmsSender,
  noteKeywords,
  parseSmsRegex,
  SMS_OVERLAP_MS,
  smsDedupeInput,
  smsSenderMatches,
  uuidv7,
  type ActivityKind,
  type EntryKind,
  type FiatCurrency,
  type ParsedSmsTransaction,
  type SmsParseMode,
  type SmsParseResponse,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

import type { SmsImport, SmsImportDraft, SmsSender, SmsSenderDraft } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, type Account } from '../accounts/hooks'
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
  peerAccountId: string | null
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
        const groupId = uuidv7(randomBytes(10))

        await ledger.saveTransfer({
          groupId,
          outId: uuidv7(randomBytes(10)),
          inId: uuidv7(randomBytes(10)),
          feeId: uuidv7(randomBytes(10)),
          fromAccountId,
          toAccountId,
          amount: input.amount,
          receivedAmount: input.amount,
          fee: input.fee,
          feeNote: input.fee > 0n ? 'SMS fee' : null,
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
        amount: input.amount,
        fee: input.fee,
        feeId: input.fee > 0n ? uuidv7(randomBytes(10)) : undefined,
        categoryId: input.categoryId,
        occurredAt: input.occurredAt,
        note: input.title.trim() || 'SMS Transaction',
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

async function callAiParseSms({
  apiUrl,
  accessToken,
  sender,
  body,
  accountName,
  accountAsset,
}: {
  apiUrl: string
  accessToken: string
  sender: string
  body: string
  accountName: string
  accountAsset: FiatCurrency
}): Promise<ParsedSmsTransaction | null> {
  try {
    const response = await fetch(`${apiUrl}/api/ai/parse-sms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ sender, body, accountName, accountAsset }),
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
  }
}

export type ScanSummary = {
  found: number
  ignored: number
  scannedAt: number
}

/**
 * Scans the Android SMS inbox for new transactional SMS from configured senders.
 * Runs automatically on app open / foreground (when enabled) and exposes `scanNow()`.
 */
export function useSmsScanner() {
  const { smsReader, apiUrl, randomBytes } = useServices()
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const session = useSession().session
  const userId = session?.user.id
  const accessToken = session?.access_token
  const profile = useProfile().data
  const sendersQuery = useSmsSenders()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const toast = useToast()

  const [isScanning, setIsScanning] = useState(false)
  const [lastSummary, setLastSummary] = useState<ScanSummary | null>(null)
  const scanningRef = useRef(false)

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const cloudAiEnabled = Boolean(profile?.cloud_ai_enabled)

  const enabledSenders = useMemo(
    () => (sendersQuery.data ?? []).filter((s) => s.enabled),
    [sendersQuery.data],
  )

  const runScan = useCallback(
    async (interactive: boolean) => {
      if (!smsReader?.isAvailable || !userId || scanningRef.current) return
      if (smsMode === 'off') {
        if (interactive) toast.show({ message: 'Turn on Smart AI or Private mode first.' })
        return
      }
      if (enabledSenders.length === 0) {
        if (interactive) toast.show({ message: 'Add at least one enabled SMS sender first.' })
        return
      }

      scanningRef.current = true
      setIsScanning(true)
      try {
        let permitted = await smsReader.hasPermission()
        if (!permitted && interactive) {
          permitted = await smsReader.requestPermission()
        }
        if (!permitted) {
          if (interactive) toast.show({ message: 'SMS permission is required to scan.' })
          return
        }

        const accounts = accountsQuery.data ?? []
        const categories = categoriesQuery.data?.all ?? []
        const accountById = new Map<string, Account>(accounts.map((a) => [a.id, a]))
        const defaultCashAccount = accounts.find((a) => !a.archived && a.type === 'cash') ?? null

        // 60-second overlap guards against delayed/out-of-order SMS timestamps.
        const minSinceMs = Math.min(
          ...enabledSenders.map((s) => {
            const createdMs = Date.parse(s.createdAt) || s.watermarkMs
            return Math.max(createdMs, s.watermarkMs - SMS_OVERLAP_MS)
          }),
        )

        const rawMessages = await smsReader.readInboxSince(minSinceMs, 200)
        if (rawMessages.length === 0) {
          setLastSummary({ found: 0, ignored: 0, scannedAt: Date.now() })
          if (interactive) toast.show({ message: 'No new SMS messages since setup.' })
          return
        }

        // Match each SMS to its configured sender and enforce strictly new (>= sender.createdAt).
        const matched: {
          msg: (typeof rawMessages)[number]
          sender: SmsSender
          hash: string
        }[] = []

        for (const msg of rawMessages) {
          const sender = enabledSenders.find((s) =>
            smsSenderMatches(msg.address, s.normalizedAddress),
          )
          if (!sender) continue
          const createdMs = Date.parse(sender.createdAt) || sender.watermarkMs
          if (msg.date < createdMs) continue
          const hash = await smsReader.hashSms(
            smsDedupeInput(sender.normalizedAddress, msg.date, msg.body),
          )
          matched.push({ msg, sender, hash })
        }

        if (matched.length === 0) {
          setLastSummary({ found: 0, ignored: 0, scannedAt: Date.now() })
          if (interactive) toast.show({ message: 'No new SMS from your trusted senders.' })
          return
        }

        const existingHashes = new Set(
          await ledger.findExistingSmsHashes(matched.map((m) => m.hash)),
        )
        const fresh = matched.filter((m) => !existingHashes.has(m.hash))

        const drafts: SmsImportDraft[] = []
        const maxDateBySender = new Map<string, number>()
        let foundCount = 0
        let ignoredCount = 0
        const nowIso = new Date().toISOString()

        for (const { msg, sender, hash } of fresh) {
          const prevMax = maxDateBySender.get(sender.id) ?? sender.watermarkMs
          if (msg.date > prevMax) maxDateBySender.set(sender.id, msg.date)

          const account = accountById.get(sender.accountId)
          const defaultAsset: FiatCurrency = account?.asset === 'USD' ? 'USD' : 'BDT'
          const canUseAi =
            smsMode === 'ai' && cloudAiEnabled && Boolean(accessToken) && apiUrl !== undefined

          if (!canUseAi && isLikelyOtpOrNonTransactional(msg.body)) {
            ignoredCount++
            drafts.push({
              id: uuidv7(randomBytes(10)),
              senderId: sender.id,
              senderAddress: msg.address,
              smsHash: hash,
              androidSmsId: msg.id,
              receivedAt: new Date(msg.date).toISOString(),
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
            continue
          }

          let parsed: ParsedSmsTransaction | null = null
          let parseMethod: 'ai' | 'regex' = 'regex'

          if (canUseAi) {
            parsed = await callAiParseSms({
              apiUrl,
              accessToken: accessToken!,
              sender: msg.address,
              body: msg.body,
              accountName: account?.name ?? sender.senderAddress,
              accountAsset: defaultAsset,
            })
            if (parsed) parseMethod = 'ai'
          }

          if (!parsed) {
            parsed = parseSmsRegex({
              sender: msg.address,
              body: msg.body,
              defaultAsset,
            })
            parseMethod = 'regex'
          }

          if (!parsed.isTransactional) {
            ignoredCount++
            drafts.push({
              id: uuidv7(randomBytes(10)),
              senderId: sender.id,
              senderAddress: msg.address,
              smsHash: hash,
              androidSmsId: msg.id,
              receivedAt: new Date(msg.date).toISOString(),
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
            continue
          }

          foundCount++
          const resolvedCategoryId =
            parsed.kind === 'transfer'
              ? null
              : (parsed.categoryId ??
                fallbackCategory(categories, parsed.kind)?.id ??
                null)

          const defaultPeerId =
            parsed.kind === 'transfer' &&
            defaultCashAccount &&
            defaultCashAccount.id !== sender.accountId &&
            defaultCashAccount.asset === parsed.asset
              ? defaultCashAccount.id
              : null

          drafts.push({
            id: uuidv7(randomBytes(10)),
            senderId: sender.id,
            senderAddress: msg.address,
            smsHash: hash,
            androidSmsId: msg.id,
            receivedAt: new Date(msg.date).toISOString(),
            rawBody: msg.body,
            status: 'pending',
            kind: parsed.kind,
            transferDirection: parsed.transferDirection,
            accountId: sender.accountId,
            peerAccountId: defaultPeerId,
            asset: parsed.asset,
            amount: parsed.amount,
            fee: parsed.fee,
            title: parsed.title,
            categoryId: resolvedCategoryId,
            parseMethod,
            updatedAt: nowIso,
          })
        }

        if (drafts.length > 0) {
          await ledger.insertSmsImports(drafts)
        }

        for (const [senderId, maxDate] of maxDateBySender) {
          await ledger.updateSmsSenderWatermark(senderId, maxDate, nowIso)
        }

        setLastSummary({ found: foundCount, ignored: ignoredCount, scannedAt: Date.now() })
        if (foundCount > 0 || maxDateBySender.size > 0) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.smsSenders(userId) })
        }
        if (interactive) {
          toast.show({
            message:
              foundCount > 0
                ? `Found ${foundCount} new transaction${foundCount === 1 ? '' : 's'}`
                : 'No new transactions found',
          })
        }
      } finally {
        scanningRef.current = false
        setIsScanning(false)
      }
    },
    [
      accessToken,
      accountsQuery.data,
      apiUrl,
      categoriesQuery.data?.all,
      cloudAiEnabled,
      enabledSenders,
      ledger,
      queryClient,
      randomBytes,
      smsMode,
      smsReader,
      toast,
      userId,
    ],
  )

  // Auto-scan on mount & when returning to foreground.
  useEffect(() => {
    void runScan(false)
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void runScan(false)
    })
    return () => sub.remove()
  }, [runScan])

  return {
    isAvailable: Boolean(smsReader?.isAvailable),
    isScanning,
    lastSummary,
    scanNow: () => runScan(true),
  }
}
