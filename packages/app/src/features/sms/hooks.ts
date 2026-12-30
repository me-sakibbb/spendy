import {
  computeIdleSenderCatchupMs,
  convertMinor,
  convertMinorInverse,
  convertOneToOneMinor,
  fallbackCategory,
  findDuplicateTransferMatch,
  isLikelyOtpOrNonTransactional,
  isUsdStablecoinPair,
  MAX_SMS_BODY_LENGTH,
  MAX_SMS_SENDER_LENGTH,
  normalizePackageName,
  normalizeSmsSender,
  noteKeywords,
  notificationDedupeInput,
  parseSmsRegex,
  proRataReceiptSplit,
  readSmsInboxPaginated,
  senderScanSinceMs,
  smsDedupeInput,
  smsSenderMatches,
  summarizeReceivable,
  uuidv7,
  type EntryKind,
  type FiatCurrency,
  type LoanDirection,
  type ParsedSmsTransaction,
  type PendingTransferCandidate,
  type SmsImportKind,
  type SmsImportSourceType,
  type SmsParseMode,
  type SmsParseResponse,
  type SmsTransferDirection,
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
import { useContacts } from '../contacts/hooks'
import { useLoans } from '../loans/hooks'
import { useProfile } from '../profile/hooks'
import { useReceivables } from '../receivables/hooks'
import { useRecurringRules } from '../recurring'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'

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
  kind: SmsImportKind
  transferDirection?: SmsTransferDirection | null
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
  loanId?: string | null
  loanAllocations?: { loanId: string; amount: bigint; loanAmount?: bigint | null }[]
  closeLoan?: boolean
  rateToBase?: string | null
  contactId?: string | null
  loanDirection?: LoanDirection | null
  receivableId?: string | null
  disbursementItemId?: string | null
  recurringRuleId?: string | null
  occurredAt: string
}

export function useConfirmSmsImport() {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const invalidateLedger = useInvalidateLedger()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async (input: ConfirmSmsInput) => {
      const nowIso = new Date().toISOString()
      const defaultTitle =
        input.item.sourceType === 'notification' ? 'App Transaction' : 'SMS Transaction'
      const note = input.title.trim() || defaultTitle
      const confirmedPayload = {
        kind: input.kind,
        transferDirection:
          input.kind === 'transfer'
            ? (input.transferDirection ?? input.item.transferDirection ?? null)
            : null,
        accountId: input.accountId,
        peerAccountId: input.kind === 'transfer' ? input.peerAccountId : null,
        amount: input.amount,
        fee: input.fee,
        title: note,
        categoryId:
          (input.kind === 'expense' || input.kind === 'income') && !input.recurringRuleId
            ? input.categoryId
            : null,
        loanId: input.kind === 'loan_repayment' ? (input.loanId ?? null) : null,
        contactId: input.kind === 'loan' ? (input.contactId ?? null) : null,
        loanDirection: input.kind === 'loan' ? (input.loanDirection ?? null) : null,
        receivableId:
          input.kind === 'receivable_receipt' || input.kind === 'disbursement'
            ? (input.receivableId ?? null)
            : null,
        disbursementItemId:
          input.kind === 'disbursement' ? (input.disbursementItemId ?? null) : null,
        recurringRuleId:
          input.kind === 'expense' || input.kind === 'income'
            ? (input.recurringRuleId ?? null)
            : null,
      }

      if (input.kind === 'transfer') {
        if (!input.peerAccountId || input.peerAccountId === input.accountId) {
          throw new Error('Pick both From and To accounts for a transfer')
        }
        const direction = input.transferDirection ?? input.item.transferDirection
        const isOut = direction !== 'in'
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
        await ledger.markSmsImportConfirmed(input.item.id, groupId, nowIso, confirmedPayload)
        return
      }

      if (input.kind === 'loan_repayment') {
        const legs =
          input.loanAllocations && input.loanAllocations.length > 0
            ? input.loanAllocations
            : input.loanId
              ? [{ loanId: input.loanId, amount: input.amount, loanAmount: null }]
              : []
        if (legs.length === 0) {
          throw new Error('Pick an open loan')
        }
        const savedIds: string[] = []
        try {
          for (let i = 0; i < legs.length; i += 1) {
            const leg = legs[i]!
            const isLastLeg = i === legs.length - 1
            const repId = uuidv7(randomBytes(10))
            await ledger.saveRepayment({
              id: repId,
              loanId: leg.loanId,
              accountId: input.accountId,
              amount: leg.amount,
              loanAmount: leg.loanAmount ?? null,
              fee: i === 0 ? input.fee : 0n,
              feeId: i === 0 && input.fee > 0n ? uuidv7(randomBytes(10)) : undefined,
              occurredAt: input.occurredAt,
              note,
              rateToBase: input.rateToBase ?? null,
              source: 'sms',
              updatedAt: nowIso,
              closeLoan: isLastLeg ? input.closeLoan : undefined,
              writeOffId: isLastLeg && input.closeLoan ? uuidv7(randomBytes(10)) : undefined,
            })
            savedIds.push(repId)
          }
        } catch (err) {
          if (savedIds.length > 0) {
            const rollbackAt = new Date(Date.now() + 1000).toISOString()
            for (const savedId of savedIds) {
              try {
                await ledger.deleteRepayment(savedId, rollbackAt)
              } catch {
                // Best-effort rollback for earlier legs.
              }
            }
            await invalidateLedger()
          }
          throw err
        }
        await ledger.markSmsImportConfirmed(input.item.id, savedIds[0]!, nowIso, confirmedPayload)
        return
      }

      if (input.kind === 'loan') {
        if (!input.contactId || !input.loanDirection) {
          throw new Error('Pick a contact and loan direction')
        }
        const loanId = uuidv7(randomBytes(10))
        const loanAsset: 'BDT' | 'USD' = input.accountAsset === 'USD' ? 'USD' : 'BDT'
        await ledger.saveLoan({
          id: loanId,
          txId: uuidv7(randomBytes(10)),
          contactId: input.contactId,
          direction: input.loanDirection,
          accountId: input.accountId,
          asset: loanAsset,
          principal: input.amount,
          fee: input.loanDirection === 'lent' ? input.fee : 0n,
          feeId:
            input.loanDirection === 'lent' && input.fee > 0n ? uuidv7(randomBytes(10)) : undefined,
          openedAt: input.occurredAt,
          dueAt: null,
          note,
          rateToBase: null,
          source: 'sms',
          updatedAt: nowIso,
        })
        await ledger.markSmsImportConfirmed(input.item.id, loanId, nowIso, confirmedPayload)
        return
      }

      if (input.kind === 'receivable_receipt') {
        if (!input.receivableId) {
          throw new Error('Pick a receivable')
        }
        const allReceivables = await ledger.listReceivables()
        const target = allReceivables.find((r) => r.id === input.receivableId)
        if (!target) {
          throw new Error('This receivable no longer exists')
        }
        const summary = summarizeReceivable({
          expectedAmount: target.expectedAmount,
          settledAt: target.settledAt,
          plannedDisbursements: target.items.map((it) => it.plannedAmount),
          receiptIncomes: target.receipts.map((rc) => rc.incomeAmount),
          receiptHolds: target.receipts.map((rc) => rc.holdAmount),
          disbursementsOut: target.disbursements.map((d) => d.amount),
        })
        const { incomePart, holdPart } = proRataReceiptSplit({
          receiptAmount: input.amount,
          expectedAmount: target.expectedAmount,
          plannedDisbursement: summary.plannedDisbursement,
          alreadyReceived: summary.receivedGross,
          alreadyHeld: summary.heldTotal,
        })
        const groupId = uuidv7(randomBytes(10))
        await ledger.recordReceivableReceipt({
          receivableId: target.id,
          groupId,
          incomeTxId: uuidv7(randomBytes(10)),
          holdTxId: uuidv7(randomBytes(10)),
          accountId: input.accountId,
          incomeAmount: incomePart,
          holdAmount: holdPart,
          occurredAt: input.occurredAt,
          note,
          rateToBase: null,
          updatedAt: nowIso,
        })
        await ledger.markSmsImportConfirmed(input.item.id, groupId, nowIso, confirmedPayload)
        return
      }

      if (input.kind === 'disbursement') {
        if (!input.receivableId) {
          throw new Error('Pick a receivable')
        }
        const txId = uuidv7(randomBytes(10))
        await ledger.recordDisbursement({
          id: txId,
          receivableId: input.receivableId,
          disbursementItemId: input.disbursementItemId ?? null,
          accountId: input.accountId,
          amount: input.amount,
          fee: input.fee,
          feeId: uuidv7(randomBytes(10)),
          occurredAt: input.occurredAt,
          note,
          rateToBase: null,
          updatedAt: nowIso,
        })
        await ledger.markSmsImportConfirmed(input.item.id, txId, nowIso, confirmedPayload)
        return
      }

      if (input.recurringRuleId) {
        const txId = uuidv7(randomBytes(10))
        await ledger.confirmRecurringOccurrence({
          ruleId: input.recurringRuleId,
          txId,
          amount: input.amount,
          accountId: input.accountId,
          asset: input.accountAsset,
          occurredAt: input.occurredAt,
          note,
          rateToBase: null,
          updatedAt: nowIso,
        })
        await ledger.markSmsImportConfirmed(input.item.id, txId, nowIso, confirmedPayload)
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
        note,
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

      await ledger.markSmsImportConfirmed(input.item.id, txId, nowIso, confirmedPayload)
    },
    onSuccess: () => {
      haptics.success()
      void Promise.all([
        invalidateLedger(),
        queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.receivables(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.splitExpenses(userId) }),
      ])
      toast.show({ message: 'Transaction confirmed' })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

const AI_PARSE_TIMEOUT_MS = 20_000
const AI_BATCH_DELAY_MS = 250
const AI_REENRICH_CAP = 15
const IMPORT_FLUSH_BATCH_SIZE = 10

function sleepMs(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

// Module-level coordination across multiple mounted `useSmsScanner()` instances (Home & Settings).
let scanInFlight = false
let queuedScan: { interactive: boolean } | null = null

async function callAiParseSms({
  apiUrl,
  accessToken,
  sender,
  body,
  accountId,
  accountName,
  accountAsset,
  source = 'sms',
  receivedAt,
}: {
  apiUrl: string
  accessToken: string
  sender: string
  body: string
  accountId: string
  accountName: string
  accountAsset: FiatCurrency
  source?: SmsImportSourceType
  receivedAt?: string
}): Promise<ParsedSmsTransaction | null> {
  const baseUrl = apiUrl.replace(/\/+$/, '')
  const trimmedSender = sender.trim().slice(0, MAX_SMS_SENDER_LENGTH) || 'SMS'
  const trimmedAccountName = accountName.trim().slice(0, MAX_SMS_SENDER_LENGTH) || trimmedSender
  const trimmedBody = body.trim().slice(0, MAX_SMS_BODY_LENGTH)
  if (!trimmedBody) return null

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), AI_PARSE_TIMEOUT_MS)
  try {
    const response = await fetch(`${baseUrl}/api/ai/parse-sms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        sender: trimmedSender,
        body: trimmedBody,
        accountId,
        accountName: trimmedAccountName,
        accountAsset,
        source,
        ...(receivedAt ? { receivedAt } : {}),
      }),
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
      peerAccountId: data.result.peerAccountId ?? null,
      loanId: data.result.loanId ?? null,
      contactId: data.result.contactId ?? null,
      loanDirection: data.result.loanDirection ?? null,
      receivableId: data.result.receivableId ?? null,
      disbursementItemId: data.result.disbursementItemId ?? null,
      recurringRuleId: data.result.recurringRuleId ?? null,
      aiConfidence: data.result.aiConfidence ?? null,
      aiReason: data.result.aiReason ?? null,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

const EMPTY_SMS_LINKS = {
  loanId: null,
  contactId: null,
  loanDirection: null,
  receivableId: null,
  disbursementItemId: null,
  recurringRuleId: null,
  aiConfidence: null,
  aiReason: null,
} as const

function resolveTransferPeerId(
  parsed: Extract<ParsedSmsTransaction, { isTransactional: true }>,
  accountId: string,
  body: string,
  accountById: ReadonlyMap<string, Account>,
  defaultCashAccount: Account | null,
): string | null {
  if (parsed.kind !== 'transfer') return null
  if (
    parsed.peerAccountId &&
    parsed.peerAccountId !== accountId &&
    accountById.has(parsed.peerAccountId)
  ) {
    return parsed.peerAccountId
  }
  const looksLikeCashOut = /\b(cash\s*out|atm|withdraw)/i.test(`${body} ${parsed.title}`)
  if (
    looksLikeCashOut &&
    defaultCashAccount &&
    defaultCashAccount.id !== accountId &&
    defaultCashAccount.asset === parsed.asset
  ) {
    return defaultCashAccount.id
  }
  return null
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

        const [existingHashesList, existingPendingImports, recentTransferPairs] = await Promise.all(
          [
            ledger.findExistingSmsHashes(uniqueCandidates.map((c) => c.hash)),
            ledger.listPendingSmsImports().catch(() => []),
            ledger.listTransferPairs(50).catch(() => []),
          ],
        )
        const recentConfirmedTransfers = recentTransferPairs.map((p) => ({
          fromAccountId: p.fromAccountId,
          toAccountId: p.toAccountId,
          amount: p.amount,
          asset: p.fromAsset,
          occurredAt: p.occurredAt,
        }))
        const existingHashes = new Set(existingHashesList)
        const pendingTransfers: PendingTransferCandidate[] = existingPendingImports
          .filter((p) => p.kind === 'transfer')
          .map((p) => ({
            id: p.id,
            accountId: p.accountId,
            peerAccountId: p.peerAccountId,
            transferDirection: p.transferDirection,
            amount: p.amount,
            asset: p.asset,
            receivedAt: p.receivedAt,
          }))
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

        let aiCallCount = 0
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

          if (isLikelyOtpOrNonTransactional(item.body)) {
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
              ...EMPTY_SMS_LINKS,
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
            if (aiCallCount > 0) await sleepMs(AI_BATCH_DELAY_MS)
            aiCallCount++
            parsed = await callAiParseSms({
              apiUrl,
              accessToken: liveToken!,
              sender: item.senderAddress,
              body: item.body,
              accountId: item.accountId,
              accountName: account?.name ?? item.senderAddress,
              accountAsset: defaultAsset,
              source: item.sourceType,
              receivedAt: new Date(item.receivedAtMs).toISOString(),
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
              ...EMPTY_SMS_LINKS,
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

          const defaultPeerId = resolveTransferPeerId(
            parsed,
            item.accountId,
            item.body,
            accountById,
            defaultCashAccount,
          )

          if (parsed.kind === 'transfer') {
            const dup = findDuplicateTransferMatch({
              accountId: item.accountId,
              peerAccountId: defaultPeerId,
              transferDirection: parsed.transferDirection,
              amount: parsed.amount,
              asset: parsed.asset,
              receivedAtMs: item.receivedAtMs,
              pendingTransfers,
              confirmedTransfers: recentConfirmedTransfers,
            })
            if (dup.duplicate) {
              if (dup.enrichPendingId && dup.enrichPeerAccountId) {
                const inBatch = pendingDrafts.find((d) => d.id === dup.enrichPendingId)
                if (inBatch) {
                  inBatch.peerAccountId = dup.enrichPeerAccountId
                } else {
                  await ledger
                    .updateSmsImportPeerAccount(
                      dup.enrichPendingId,
                      dup.enrichPeerAccountId,
                      nowIso,
                    )
                    .catch(() => {})
                }
                const tracked = pendingTransfers.find((p) => p.id === dup.enrichPendingId)
                if (tracked) tracked.peerAccountId = dup.enrichPeerAccountId
              }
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
                ...EMPTY_SMS_LINKS,
                parseMethod,
                updatedAt: nowIso,
              })
              if (pendingDrafts.length >= IMPORT_FLUSH_BATCH_SIZE) {
                await flushDraftBatch()
              }
              continue
            }
          }

          foundCount++
          const resolvedCategoryId =
            parsed.kind === 'expense' || parsed.kind === 'income'
              ? (parsed.categoryId ?? fallbackCategory(categories, parsed.kind)?.id ?? null)
              : null

          const draftId = uuidv7(randomBytes(10))
          const receivedAtIso = new Date(item.receivedAtMs).toISOString()
          if (parsed.kind === 'transfer') {
            pendingTransfers.push({
              id: draftId,
              accountId: item.accountId,
              peerAccountId: defaultPeerId,
              transferDirection: parsed.transferDirection,
              amount: parsed.amount,
              asset: parsed.asset,
              receivedAt: receivedAtIso,
            })
          }

          pendingDrafts.push({
            id: draftId,
            sourceType: item.sourceType,
            senderId: item.senderId,
            notificationAppId: item.notificationAppId,
            senderAddress: item.senderAddress,
            smsHash: item.hash,
            androidSmsId: item.androidId,
            receivedAt: receivedAtIso,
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
            loanId: parsed.kind === 'loan_repayment' ? (parsed.loanId ?? null) : null,
            contactId: parsed.kind === 'loan' ? (parsed.contactId ?? null) : null,
            loanDirection: parsed.kind === 'loan' ? (parsed.loanDirection ?? null) : null,
            receivableId:
              parsed.kind === 'receivable_receipt' || parsed.kind === 'disbursement'
                ? (parsed.receivableId ?? null)
                : null,
            disbursementItemId:
              parsed.kind === 'disbursement' ? (parsed.disbursementItemId ?? null) : null,
            recurringRuleId:
              parsed.kind === 'expense' || parsed.kind === 'income'
                ? (parsed.recurringRuleId ?? null)
                : null,
            aiConfidence: parsed.aiConfidence ?? null,
            aiReason: parsed.aiReason ?? null,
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

        // Upgrade any previously regex-parsed pending items with AI once Smart AI is available.
        if (canUseAi) {
          const regexPending = existingPendingImports
            .filter(
              (p) =>
                p.parseMethod === 'regex' &&
                p.sourceType !== 'connector' &&
                Boolean(p.rawBody?.trim()) &&
                Boolean(p.accountId),
            )
            .slice(0, AI_REENRICH_CAP)
          let upgradedAny = false
          for (const pending of regexPending) {
            if (aiCallCount > 0) await sleepMs(AI_BATCH_DELAY_MS)
            aiCallCount++
            const acct = pending.accountId ? accountById.get(pending.accountId) : undefined
            const defaultAsset: FiatCurrency =
              acct?.asset === 'USD' || acct?.type === 'crypto_exchange' ? 'USD' : 'BDT'
            let aiParsed = await callAiParseSms({
              apiUrl,
              accessToken: liveToken!,
              sender: pending.senderAddress,
              body: pending.rawBody!,
              accountId: pending.accountId!,
              accountName: acct?.name ?? pending.senderAddress,
              accountAsset: defaultAsset,
              source: pending.sourceType,
              receivedAt: pending.receivedAt,
            })
            if (!aiParsed || !aiParsed.isTransactional) continue
            const isRedotPay =
              /redotpay/i.test(acct?.name ?? '') || /redotpay/i.test(pending.senderAddress)
            aiParsed = convertParsedToAccountAsset(
              aiParsed,
              defaultAsset,
              rates?.usdBdt,
              isRedotPay,
            )
            if (!aiParsed.isTransactional) continue
            const peerId = resolveTransferPeerId(
              aiParsed,
              pending.accountId!,
              pending.rawBody!,
              accountById,
              defaultCashAccount,
            )
            const categoryId =
              aiParsed.kind === 'expense' || aiParsed.kind === 'income'
                ? (aiParsed.categoryId ??
                  pending.categoryId ??
                  fallbackCategory(categories, aiParsed.kind)?.id ??
                  null)
                : null
            await ledger
              .updateSmsImportParsed(
                pending.id,
                {
                  kind: aiParsed.kind,
                  transferDirection: aiParsed.transferDirection,
                  peerAccountId: peerId,
                  asset: aiParsed.asset,
                  amount: aiParsed.amount,
                  fee: aiParsed.fee,
                  title: aiParsed.title,
                  categoryId,
                  loanId: aiParsed.kind === 'loan_repayment' ? (aiParsed.loanId ?? null) : null,
                  contactId: aiParsed.kind === 'loan' ? (aiParsed.contactId ?? null) : null,
                  loanDirection: aiParsed.kind === 'loan' ? (aiParsed.loanDirection ?? null) : null,
                  receivableId:
                    aiParsed.kind === 'receivable_receipt' || aiParsed.kind === 'disbursement'
                      ? (aiParsed.receivableId ?? null)
                      : null,
                  disbursementItemId:
                    aiParsed.kind === 'disbursement' ? (aiParsed.disbursementItemId ?? null) : null,
                  recurringRuleId:
                    aiParsed.kind === 'expense' || aiParsed.kind === 'income'
                      ? (aiParsed.recurringRuleId ?? null)
                      : null,
                  aiConfidence: aiParsed.aiConfidence ?? null,
                  aiReason: aiParsed.aiReason ?? null,
                  parseMethod: 'ai',
                },
                new Date().toISOString(),
              )
              .catch(() => {})
            upgradedAny = true
          }
          if (upgradedAny) insertedAnyPending = true
        }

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
        const liveToken =
          (await supabase.auth.getSession().catch(() => null))?.data.session?.access_token ??
          accessToken
        const canUseAi =
          smsMode === 'ai' && cloudAiEnabled && Boolean(liveToken) && apiUrl !== undefined

        let parsed: ParsedSmsTransaction | null = null
        let parseMethod: 'ai' | 'regex' = 'regex'

        if (canUseAi) {
          parsed = await callAiParseSms({
            apiUrl,
            accessToken: liveToken!,
            sender: app.appName,
            body: notif.body,
            accountId: app.accountId,
            accountName: account?.name ?? app.appName,
            accountAsset: defaultAsset,
            source: 'notification',
            receivedAt: new Date(notif.postedAt).toISOString(),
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
          parsed.kind === 'expense' || parsed.kind === 'income'
            ? (parsed.categoryId ?? fallbackCategory(categories, parsed.kind)?.id ?? null)
            : null
        const accountById = new Map<string, Account>(accounts.map((a) => [a.id, a]))
        const defaultPeerId = resolveTransferPeerId(
          parsed,
          app.accountId,
          notif.body,
          accountById,
          defaultCashAccount,
        )

        if (parsed.kind === 'transfer') {
          const [existingPending, recentPairs] = await Promise.all([
            ledger.listPendingSmsImports().catch(() => []),
            ledger.listTransferPairs(50).catch(() => []),
          ])
          const dup = findDuplicateTransferMatch({
            accountId: app.accountId,
            peerAccountId: defaultPeerId,
            transferDirection: parsed.transferDirection,
            amount: parsed.amount,
            asset: parsed.asset,
            receivedAtMs: notif.postedAt,
            pendingTransfers: existingPending
              .filter((p) => p.kind === 'transfer')
              .map((p) => ({
                id: p.id,
                accountId: p.accountId,
                peerAccountId: p.peerAccountId,
                transferDirection: p.transferDirection,
                amount: p.amount,
                asset: p.asset,
                receivedAt: p.receivedAt,
              })),
            confirmedTransfers: recentPairs.map((p) => ({
              fromAccountId: p.fromAccountId,
              toAccountId: p.toAccountId,
              amount: p.amount,
              asset: p.fromAsset,
              occurredAt: p.occurredAt,
            })),
          })
          if (dup.duplicate) {
            if (dup.enrichPendingId && dup.enrichPeerAccountId) {
              await ledger
                .updateSmsImportPeerAccount(dup.enrichPendingId, dup.enrichPeerAccountId, nowIso)
                .catch(() => {})
              void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
            }
            toast.show({ message: 'Matches an existing transfer alert' })
            return
          }
        }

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
            loanId: parsed.kind === 'loan_repayment' ? (parsed.loanId ?? null) : null,
            contactId: parsed.kind === 'loan' ? (parsed.contactId ?? null) : null,
            loanDirection: parsed.kind === 'loan' ? (parsed.loanDirection ?? null) : null,
            receivableId:
              parsed.kind === 'receivable_receipt' || parsed.kind === 'disbursement'
                ? (parsed.receivableId ?? null)
                : null,
            disbursementItemId:
              parsed.kind === 'disbursement' ? (parsed.disbursementItemId ?? null) : null,
            recurringRuleId:
              parsed.kind === 'expense' || parsed.kind === 'income'
                ? (parsed.recurringRuleId ?? null)
                : null,
            aiConfidence: parsed.aiConfidence ?? null,
            aiReason: parsed.aiReason ?? null,
            parseMethod,
            updatedAt: nowIso,
          },
        ])
        void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
        toast.show({ message: 'Added to pending transactions in Activity' })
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

/** Re-runs Smart AI parsing on an existing pending import with the latest user context. */
export function useReanalyzeSmsImport() {
  const { apiUrl } = useServices()
  const supabase = useSupabase()
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const session = useSession().session
  const userId = session?.user.id
  const accessToken = session?.access_token
  const accountsQuery = useAccounts()
  const rates = useRates().data
  const categoriesQuery = useCategories()
  const toast = useToast()

  return useMutation({
    mutationFn: async (item: SmsImport): Promise<SmsImport> => {
      if (!item.rawBody?.trim() || !item.accountId || item.sourceType === 'connector') {
        throw new Error('This entry cannot be re-analyzed')
      }
      if (!apiUrl) {
        throw new Error('AI service is not configured')
      }
      const liveToken =
        (await supabase.auth.getSession().catch(() => null))?.data.session?.access_token ??
        accessToken
      if (!liveToken) {
        throw new Error('Sign in required to use Smart AI')
      }

      const accounts = accountsQuery.data ?? []
      const categories = categoriesQuery.data?.all ?? []
      const accountById = new Map<string, Account>(accounts.map((a) => [a.id, a]))
      const defaultCashAccount = accounts.find((a) => !a.archived && a.type === 'cash') ?? null
      const acct = accountById.get(item.accountId)
      const defaultAsset: FiatCurrency =
        acct?.asset === 'USD' || acct?.type === 'crypto_exchange' ? 'USD' : 'BDT'

      let aiParsed = await callAiParseSms({
        apiUrl,
        accessToken: liveToken,
        sender: item.senderAddress,
        body: item.rawBody,
        accountId: item.accountId,
        accountName: acct?.name ?? item.senderAddress,
        accountAsset: defaultAsset,
        source: item.sourceType,
        receivedAt: item.receivedAt,
      })
      if (!aiParsed || !aiParsed.isTransactional) {
        throw new Error('AI could not extract a transaction from this message')
      }

      const isRedotPay = /redotpay/i.test(acct?.name ?? '') || /redotpay/i.test(item.senderAddress)
      aiParsed = convertParsedToAccountAsset(aiParsed, defaultAsset, rates?.usdBdt, isRedotPay)
      if (!aiParsed.isTransactional) {
        throw new Error('AI could not extract a transaction from this message')
      }

      const peerId = resolveTransferPeerId(
        aiParsed,
        item.accountId,
        item.rawBody,
        accountById,
        defaultCashAccount,
      )
      const categoryId =
        aiParsed.kind === 'expense' || aiParsed.kind === 'income'
          ? (aiParsed.categoryId ??
            item.categoryId ??
            fallbackCategory(categories, aiParsed.kind)?.id ??
            null)
          : null

      const nowIso = new Date().toISOString()
      const update = {
        kind: aiParsed.kind,
        transferDirection: aiParsed.transferDirection,
        peerAccountId: peerId,
        asset: aiParsed.asset,
        amount: aiParsed.amount,
        fee: aiParsed.fee,
        title: aiParsed.title,
        categoryId,
        loanId: aiParsed.kind === 'loan_repayment' ? (aiParsed.loanId ?? null) : null,
        contactId: aiParsed.kind === 'loan' ? (aiParsed.contactId ?? null) : null,
        loanDirection: aiParsed.kind === 'loan' ? (aiParsed.loanDirection ?? null) : null,
        receivableId:
          aiParsed.kind === 'receivable_receipt' || aiParsed.kind === 'disbursement'
            ? (aiParsed.receivableId ?? null)
            : null,
        disbursementItemId:
          aiParsed.kind === 'disbursement' ? (aiParsed.disbursementItemId ?? null) : null,
        recurringRuleId:
          aiParsed.kind === 'expense' || aiParsed.kind === 'income'
            ? (aiParsed.recurringRuleId ?? null)
            : null,
        aiConfidence: aiParsed.aiConfidence ?? null,
        aiReason: aiParsed.aiReason ?? null,
        parseMethod: 'ai' as const,
      }

      await ledger.updateSmsImportParsed(item.id, update, nowIso)
      return {
        ...item,
        ...update,
        updatedAt: nowIso,
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
      toast.show({ message: 'Re-analyzed with AI' })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

/**
 * Shared controller for the Pending Transactions section and ReviewSmsSheet (rendered in Activity).
 */
export function usePendingSmsController() {
  const smsScanner = useSmsScanner()
  const pendingSms = usePendingSmsImports()
  const confirmSms = useConfirmSmsImport()
  const dismissSms = useDismissSmsImport()
  const reanalyzeSms = useReanalyzeSmsImport()
  const [reviewingSms, setReviewingSms] = useState<SmsImport | null>(null)
  const smsAccounts = useAccounts()
  const smsCategories = useCategories()
  const smsLoans = useLoans()
  const smsContacts = useContacts()
  const smsReceivables = useReceivables()
  const smsRecurring = useRecurringRules()

  const accountsById = useMemo(
    () => new Map<string, Account>((smsAccounts.data ?? []).map((a) => [a.id, a])),
    [smsAccounts.data],
  )
  const loansById = useMemo(() => smsLoans.data?.byId ?? new Map(), [smsLoans.data])
  const openLoans = useMemo(
    () => (smsLoans.data?.items ?? []).filter((l) => l.status !== 'settled'),
    [smsLoans.data],
  )
  const contactsList = useMemo(() => smsContacts.data?.live ?? [], [smsContacts.data])
  const contactsById = useMemo(() => smsContacts.data?.byId ?? new Map(), [smsContacts.data])
  const receivablesList = useMemo(() => smsReceivables.data?.items ?? [], [smsReceivables.data])
  const receivablesById = useMemo(
    () => new Map(receivablesList.map((r) => [r.id, r])),
    [receivablesList],
  )
  const recurringList = useMemo(() => smsRecurring.data?.active ?? [], [smsRecurring.data])
  const recurringById = useMemo(() => new Map(recurringList.map((r) => [r.id, r])), [recurringList])

  return {
    items: pendingSms.data ?? [],
    accounts: smsAccounts.data ?? [],
    accountsById,
    categories: smsCategories.data,
    categoriesById: smsCategories.data?.byId ?? new Map(),
    openLoans,
    loansById,
    contacts: contactsList,
    contactsById,
    receivables: receivablesList,
    receivablesById,
    recurringRules: recurringList,
    recurringById,
    isScanning: smsScanner.isScanning,
    reviewing: reviewingSms,
    isConfirming: confirmSms.isPending,
    isDismissing: dismissSms.isPending,
    isReanalyzing: reanalyzeSms.isPending,
    scanNow: () => void smsScanner.scanNow(),
    scanBackground: () => smsScanner.scanBackground(),
    refetch: () => pendingSms.refetch(),
    openReview: (item: SmsImport) => setReviewingSms(item),
    closeReview: () => setReviewingSms(null),
    quickConfirm: (item: SmsImport) => {
      if (!item.accountId || !item.amount || !item.kind || item.aiConfidence === 'low') return
      const acct = accountsById.get(item.accountId)
      const peerAcct = item.peerAccountId ? accountsById.get(item.peerAccountId) : undefined
      confirmSms.mutate({
        item,
        kind: item.kind,
        transferDirection: item.transferDirection,
        accountId: item.accountId,
        accountAsset: acct?.asset ?? item.asset ?? undefined,
        accountScale: acct?.scale,
        peerAccountId: item.peerAccountId,
        peerAsset: peerAcct?.asset,
        peerScale: peerAcct?.scale,
        amount: item.amount,
        fee: item.fee,
        title: item.title ?? item.senderAddress,
        categoryId: item.categoryId,
        loanId: item.loanId,
        contactId: item.contactId,
        loanDirection: item.loanDirection,
        receivableId: item.receivableId,
        disbursementItemId: item.disbursementItemId,
        recurringRuleId: item.recurringRuleId,
        occurredAt: item.receivedAt,
      })
    },
    confirmFromSheet: (input: Parameters<typeof confirmSms.mutate>[0]) => {
      void confirmSms.mutateAsync(input).then(() => setReviewingSms(null))
    },
    reanalyze: (item: SmsImport) => {
      void reanalyzeSms.mutateAsync(item).then((updated) => {
        setReviewingSms((prev) => (prev?.id === updated.id ? updated : prev))
      })
    },
    dismiss: (item: SmsImport) => dismissSms.mutate(item.id),
    dismissById: (id: string) => {
      void dismissSms.mutateAsync(id).then(() => setReviewingSms(null))
    },
  }
}
