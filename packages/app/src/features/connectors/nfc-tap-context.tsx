import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import type { Connector } from '../../data/ledger'
import { useServices, type NfcTapPayload } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import {
  matchRapidPassConnector,
  useConnectors,
  useProcessRapidPassScan,
  useSyncRapidPassNfc,
  type RapidPassSyncResult,
} from './hooks'
import { NfcSwipeOverlay } from './nfc-swipe-overlay'

export type NfcTapState =
  | { phase: 'idle' }
  | { phase: 'scanning'; connector: Connector | null; nfcEnabled: boolean }
  | { phase: 'processing'; cardIdm?: string }
  | { phase: 'result'; result: RapidPassSyncResult }
  | { phase: 'error'; message: string; connector: Connector | null }

type NfcTapContextValue = {
  state: NfcTapState
  openManualScan: (connector: Connector) => Promise<void>
  retryScan: () => void
  dismiss: () => void
  setState: (next: NfcTapState) => void
}

const NfcTapContext = createContext<NfcTapContextValue | null>(null)

export function useNfcTap(): NfcTapContextValue {
  const ctx = useContext(NfcTapContext)
  if (!ctx) {
    throw new Error('useNfcTap must be used inside <NfcTapProvider>')
  }
  return ctx
}

export function NfcTapProvider({ children }: { children: ReactNode }) {
  const { nfcReader } = useServices()
  const syncNfc = useSyncRapidPassNfc()
  const [state, setState] = useState<NfcTapState>({ phase: 'idle' })
  const lastConnectorRef = useRef<Connector | null>(null)

  const openManualScan = useCallback(
    async (connector: Connector) => {
      if (!nfcReader?.isAvailable) return
      lastConnectorRef.current = connector

      const enabled = await nfcReader.isEnabled()
      setState({ phase: 'scanning', connector, nfcEnabled: enabled })
      if (!enabled) return

      try {
        const result = await syncNfc.mutateAsync(connector)
        setState({ phase: 'result', result })
      } catch (err) {
        const msg = errorMessage(err)
        if (/cancelled/i.test(msg)) {
          setState({ phase: 'idle' })
          return
        }
        setState({ phase: 'error', message: msg, connector })
      }
    },
    [nfcReader, syncNfc],
  )

  const retryScan = useCallback(() => {
    const connector =
      state.phase === 'error' || state.phase === 'scanning'
        ? state.connector
        : lastConnectorRef.current
    if (connector) {
      void openManualScan(connector)
    } else {
      setState({ phase: 'idle' })
    }
  }, [openManualScan, state])

  const dismiss = useCallback(() => {
    if (state.phase === 'scanning') {
      nfcReader?.cancelScan()
    }
    setState({ phase: 'idle' })
  }, [nfcReader, state.phase])

  const value = useMemo<NfcTapContextValue>(
    () => ({
      state,
      openManualScan,
      retryScan,
      dismiss,
      setState,
    }),
    [dismiss, openManualScan, retryScan, state],
  )

  return <NfcTapContext.Provider value={value}>{children}</NfcTapContext.Provider>
}

/**
 * Mounted once in the signed-in mobile layout to handle Android tap-to-open
 * (ACTION_TECH_DISCOVERED) events both on cold start and while already open,
 * and to render the animated Midnight Mint card-swipe overlay.
 */
export function NfcTapHost() {
  const { nfcReader } = useServices()
  const userId = useSession().session?.user.id
  const connectorsQuery = useConnectors()
  const processScan = useProcessRapidPassScan()
  const { state, setState, retryScan, dismiss } = useNfcTap()

  const [queuedPayload, setQueuedPayload] = useState<NfcTapPayload | null>(null)
  const processedIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!nfcReader?.isAvailable) return

    const pending = nfcReader.consumePendingTap?.()
    if (pending && !processedIdsRef.current.has(pending.id)) {
      setQueuedPayload(pending)
    }

    const unsubscribe = nfcReader.subscribeCardTaps?.((payload) => {
      if (!processedIdsRef.current.has(payload.id)) {
        setQueuedPayload(payload)
      }
    })
    return () => {
      unsubscribe?.()
    }
  }, [nfcReader])

  useEffect(() => {
    if (!queuedPayload) return
    if (!userId || !connectorsQuery.isFetched) return
    if (processedIdsRef.current.has(queuedPayload.id)) {
      setQueuedPayload(null)
      return
    }

    processedIdsRef.current.add(queuedPayload.id)
    const payload = queuedPayload
    setQueuedPayload(null)

    if (payload.error !== undefined || !payload.idmHex || !payload.blocksHex) {
      setState({
        phase: 'error',
        message: payload.error ?? 'Could not read card',
        connector: null,
      })
      return
    }

    const connector = matchRapidPassConnector(connectorsQuery.data ?? [], payload.idmHex)
    setState({ phase: 'processing', cardIdm: payload.idmHex })

    void processScan
      .mutateAsync({
        scan: { idmHex: payload.idmHex, blocksHex: payload.blocksHex },
        connector,
      })
      .then((result) => {
        setState({ phase: 'result', result })
      })
      .catch((err) => {
        setState({
          phase: 'error',
          message: errorMessage(err),
          connector,
        })
      })
  }, [
    connectorsQuery.data,
    connectorsQuery.isFetched,
    processScan,
    queuedPayload,
    setState,
    userId,
  ])

  if (state.phase === 'idle') return null

  return <NfcSwipeOverlay state={state} onDismiss={dismiss} onRetry={retryScan} />
}
