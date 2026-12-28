import {
  buildRapidPassImportTitle,
  connectorDedupeInput,
  findConnectorDuplicateMatch,
  parseRapidPassFeliCaBlocks,
  RAPID_PASS_APP_NAME,
  RAPID_PASS_PACKAGE_NAME,
  resolveRapidPassCategoryId,
  uuidv7,
  type CategoryCandidate,
  type ConnectorExistingImportCandidate,
  type ConnectorProvider,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { Connector, ConnectorDraft, LedgerRepository, SmsImportDraft } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import {
  useHaptics,
  useLedger,
  useServices,
  type NfcReader,
  type NfcScanResult,
} from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories } from '../categories/hooks'
import { useNotificationApps } from '../sms/hooks'
import { useToast } from '../toast/toast'

const CROSS_SOURCE_LOOKBACK_MS = 8 * 24 * 60 * 60_000

export function useConnectors() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.connectors(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listConnectors(),
  })
}

export function useUpsertConnector() {
  const ledger = useLedger()
  const { randomBytes, notificationReader } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()
  const notificationApps = useNotificationApps().data ?? []

  return useMutation({
    mutationFn: async (input: {
      existing?: Connector
      provider: ConnectorProvider
      displayName: string
      accountId: string
      fundingAccountId: string | null
      watchAppNotifications: boolean
      enabled?: boolean
    }) => {
      const nowMs = Date.now()
      const nowIso = new Date(nowMs).toISOString()
      const draft: ConnectorDraft = {
        id: input.existing?.id ?? uuidv7(randomBytes(10)),
        provider: input.provider,
        displayName: input.displayName.trim(),
        accountId: input.accountId,
        fundingAccountId: input.fundingAccountId,
        externalId: input.existing?.externalId ?? null,
        config: {
          ...input.existing?.config,
          watchAppNotifications: input.watchAppNotifications,
        },
        enabled: input.enabled ?? input.existing?.enabled ?? true,
        lastSyncedAt: input.existing?.lastSyncedAt ?? null,
        watermarkMs: input.existing?.watermarkMs ?? nowMs,
        updatedAt: nowIso,
      }
      await ledger.upsertConnector(draft)

      if (input.provider === 'rapid_pass' && notificationReader?.isAvailable) {
        const existingApp = notificationApps.find((a) => a.packageName === RAPID_PASS_PACKAGE_NAME)
        if (input.watchAppNotifications) {
          await ledger.upsertNotificationApp({
            id: existingApp?.id ?? uuidv7(randomBytes(10)),
            packageName: RAPID_PASS_PACKAGE_NAME,
            appName: RAPID_PASS_APP_NAME,
            accountId: input.accountId,
            label: draft.displayName,
            enabled: true,
            watermarkMs: existingApp?.watermarkMs ?? nowMs,
            updatedAt: nowIso,
          })
        } else if (existingApp && existingApp.enabled) {
          await ledger.upsertNotificationApp({
            id: existingApp.id,
            packageName: existingApp.packageName,
            appName: existingApp.appName,
            accountId: existingApp.accountId,
            label: existingApp.label,
            enabled: false,
            watermarkMs: existingApp.watermarkMs,
            updatedAt: nowIso,
          })
        }
      }

      return draft
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationApps(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useToggleConnector() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async ({ connector, enabled }: { connector: Connector; enabled: boolean }) => {
      const nowMs = Date.now()
      await ledger.upsertConnector({
        id: connector.id,
        provider: connector.provider,
        displayName: connector.displayName,
        accountId: connector.accountId,
        fundingAccountId: connector.fundingAccountId,
        externalId: connector.externalId,
        config: connector.config,
        enabled,
        lastSyncedAt: connector.lastSyncedAt,
        watermarkMs: connector.watermarkMs,
        updatedAt: new Date(nowMs).toISOString(),
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export function useDeleteConnector() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: (id: string) => ledger.deleteConnector(id, new Date().toISOString()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(userId) })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
  })
}

export type RapidPassSyncedItem = {
  importId: string | null
  kind: 'trip' | 'recharge'
  title: string
  amountMinor: bigint
  balanceAfterMinor: bigint
  occurredAt: string
  fromStation: string | null
  toStation: string | null
}

export type RapidPassSyncResult = {
  cardIdm: string
  connectorId: string | null
  connectorName: string
  linked: boolean
  balanceMinor: bigint | null
  importedCount: number
  skippedDuplicates: number
  newItems: RapidPassSyncedItem[]
  recentCardItems: RapidPassSyncedItem[]
}

/**
 * Picks the best matching enabled Rapid Pass connector for a tapped FeliCa card IDm:
 * exact externalId match first, then an unlinked Rapid Pass connector, then any enabled one.
 */
export function matchRapidPassConnector(
  connectors: readonly Connector[],
  idmHex: string,
): Connector | null {
  const cleanIdm = idmHex.trim().toUpperCase()
  const enabled = connectors.filter((c) => c.enabled && c.provider === 'rapid_pass')
  if (enabled.length === 0) return null

  return (
    enabled.find((c) => c.externalId?.trim().toUpperCase() === cleanIdm) ??
    enabled.find((c) => c.externalId === null) ??
    enabled[0] ??
    null
  )
}

async function processRapidPassScan(params: {
  scan: NfcScanResult
  connector: Connector | null
  ledger: LedgerRepository
  nfcReader: NfcReader
  randomBytes: (length: number) => Uint8Array
  categories: readonly CategoryCandidate[]
}): Promise<RapidPassSyncResult> {
  const { scan, connector, ledger, nfcReader, randomBytes, categories } = params
  const parsed = parseRapidPassFeliCaBlocks(scan.idmHex, scan.blocksHex)

  const recentCardItems: RapidPassSyncedItem[] = parsed.events.slice(0, 5).map((event) => ({
    importId: null,
    kind: event.kind,
    title: buildRapidPassImportTitle(event),
    amountMinor: event.amountMinor,
    balanceAfterMinor: event.balanceAfterMinor,
    occurredAt: event.occurredAt,
    fromStation: event.fromStation,
    toStation: event.toStation,
  }))

  if (!connector) {
    return {
      cardIdm: scan.idmHex,
      connectorId: null,
      connectorName: 'Rapid Pass',
      linked: false,
      balanceMinor: parsed.balanceMinor,
      importedCount: 0,
      skippedDuplicates: 0,
      newItems: [],
      recentCardItems,
    }
  }

  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()

  const candidateHashes: { hash: string; event: (typeof parsed.events)[number] }[] = []
  for (const event of parsed.events) {
    const dedupeInput = connectorDedupeInput(connector.provider, scan.idmHex, event.eventKey)
    const hash = await nfcReader.hashEntry(dedupeInput)
    candidateHashes.push({ hash, event })
  }

  const existingHashes = new Set(
    candidateHashes.length > 0
      ? await ledger.findExistingSmsHashes(candidateHashes.map((c) => c.hash))
      : [],
  )

  const lookbackIso = new Date(nowMs - CROSS_SOURCE_LOOKBACK_MS).toISOString()
  const [recentImports, recentTxPage] = await Promise.all([
    ledger.listRecentAccountSmsImports(connector.accountId, lookbackIso),
    ledger.listTransactions(
      {
        start: lookbackIso,
        end: nowIso,
        accountIds: [connector.accountId],
      },
      null,
      100,
    ),
  ])

  const importCandidates: ConnectorExistingImportCandidate[] = recentImports.map((imp) => ({
    id: imp.id,
    accountId: imp.accountId,
    kind: imp.kind,
    amount: imp.amount,
    receivedAt: imp.receivedAt,
    status: imp.status,
    connectorMeta: imp.connectorMeta,
  }))
  const drafts: SmsImportDraft[] = []
  const newItems: RapidPassSyncedItem[] = []
  let skippedDuplicates = 0

  for (const { hash, event } of candidateHashes) {
    if (existingHashes.has(hash)) {
      skippedDuplicates += 1
      continue
    }

    const isCrossSourceDuplicate = findConnectorDuplicateMatch(
      {
        accountId: connector.accountId,
        kind: event.kind,
        amountMinor: event.amountMinor,
        balanceAfterMinor: event.balanceAfterMinor,
        occurredAt: event.occurredAt,
      },
      importCandidates,
      recentTxPage.items,
    )
    if (isCrossSourceDuplicate) {
      skippedDuplicates += 1
      continue
    }

    const title = buildRapidPassImportTitle(event)
    const isRecharge = event.kind === 'recharge'
    const categoryId = resolveRapidPassCategoryId(categories, [], event, title)
    const importId = uuidv7(randomBytes(10))

    const draft: SmsImportDraft = {
      id: importId,
      sourceType: 'connector',
      senderId: null,
      notificationAppId: null,
      connectorId: connector.id,
      connectorMeta: {
        syncSource: 'nfc',
        cardIdm: scan.idmHex,
        headerHex: event.headerHex,
        balanceAfterMinor: event.balanceAfterMinor.toString(),
        fromStation: event.fromStation,
        toStation: event.toStation,
      },
      senderAddress: connector.displayName,
      smsHash: hash,
      androidSmsId: null,
      receivedAt: event.occurredAt,
      rawBody: null,
      status: 'pending',
      kind: isRecharge ? 'transfer' : 'expense',
      transferDirection: isRecharge ? 'in' : null,
      accountId: connector.accountId,
      peerAccountId: isRecharge ? connector.fundingAccountId : null,
      asset: 'BDT',
      amount: event.amountMinor,
      fee: 0n,
      title,
      categoryId,
      loanId: null,
      contactId: null,
      loanDirection: null,
      receivableId: null,
      recurringRuleId: null,
      parseMethod: 'none',
      updatedAt: nowIso,
    }
    drafts.push(draft)
    newItems.push({
      importId,
      kind: event.kind,
      title,
      amountMinor: event.amountMinor,
      balanceAfterMinor: event.balanceAfterMinor,
      occurredAt: event.occurredAt,
      fromStation: event.fromStation,
      toStation: event.toStation,
    })

    // Track in-batch items so two identical entries in the same card read don't collide.
    importCandidates.push({
      id: draft.id,
      accountId: draft.accountId,
      kind: draft.kind,
      amount: draft.amount,
      receivedAt: draft.receivedAt,
      status: draft.status,
      connectorMeta: draft.connectorMeta ?? null,
    })
  }

  if (drafts.length > 0) {
    await ledger.insertSmsImports(drafts)
  }

  await ledger.upsertConnector({
    id: connector.id,
    provider: connector.provider,
    displayName: connector.displayName,
    accountId: connector.accountId,
    fundingAccountId: connector.fundingAccountId,
    externalId: scan.idmHex,
    config: {
      ...connector.config,
      ...(parsed.balanceMinor !== null ? { lastBalanceMinor: parsed.balanceMinor.toString() } : {}),
    },
    enabled: connector.enabled,
    lastSyncedAt: nowIso,
    watermarkMs: nowMs,
    updatedAt: nowIso,
  })

  return {
    cardIdm: scan.idmHex,
    connectorId: connector.id,
    connectorName: connector.displayName,
    linked: true,
    balanceMinor: parsed.balanceMinor,
    importedCount: drafts.length,
    skippedDuplicates,
    newItems,
    recentCardItems,
  }
}

/**
 * Processes an already-captured FeliCa scan (from tap-to-open or foreground reader mode)
 * and queues any new trips/recharges into Home Pending.
 */
export function useProcessRapidPassScan() {
  const ledger = useLedger()
  const { nfcReader, randomBytes } = useServices()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const categories = useCategories().data?.all ?? []

  return useMutation({
    mutationFn: async (input: {
      scan: NfcScanResult
      connector: Connector | null
    }): Promise<RapidPassSyncResult> => {
      if (!nfcReader?.isAvailable) {
        throw new Error('NFC card reading is only available in the Android app')
      }
      const result = await processRapidPassScan({
        scan: input.scan,
        connector: input.connector,
        ledger,
        nfcReader,
        randomBytes,
        categories,
      })
      haptics.success()
      return result
    },
    onSuccess: (result) => {
      if (result.linked) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(userId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
      }
    },
  })
}

/**
 * Reads a physical Dhaka Rapid Pass / MRT Pass card via Android NFC-F, parses trip & recharge
 * deltas, runs 2-layer cross-source deduplication, and queues new items into Home Pending.
 */
export function useSyncRapidPassNfc() {
  const ledger = useLedger()
  const { nfcReader, randomBytes } = useServices()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const categories = useCategories().data?.all ?? []

  return useMutation({
    mutationFn: async (connector: Connector): Promise<RapidPassSyncResult> => {
      if (!nfcReader?.isAvailable) {
        throw new Error('NFC card reading is only available in the Android app')
      }

      const scan = await nfcReader.scanRapidPassCard(30_000)
      const result = await processRapidPassScan({
        scan,
        connector,
        ledger,
        nfcReader,
        randomBytes,
        categories,
      })
      haptics.success()
      return result
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(userId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
    },
  })
}
