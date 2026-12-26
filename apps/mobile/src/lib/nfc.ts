import type { NfcReader, NfcScanResult } from '@spendy/app'
import { requireOptionalNativeModule } from 'expo'
import * as Crypto from 'expo-crypto'

type NativeSpendyNfcModule = {
  isSupported: () => boolean
  isEnabled: () => boolean
  openSettings: () => boolean
  cancelScan: () => void
  scanRapidPassCard: (timeoutMs: number) => Promise<NfcScanResult>
}

const nativeModule = requireOptionalNativeModule<NativeSpendyNfcModule>('SpendyNfc')

export const nfcReader: NfcReader = {
  isAvailable: Boolean(nativeModule),
  isSupported: async () => (nativeModule ? nativeModule.isSupported() : false),
  isEnabled: async () => (nativeModule ? nativeModule.isEnabled() : false),
  openSettings: async () => (nativeModule ? nativeModule.openSettings() : false),
  scanRapidPassCard: async (timeoutMs = 30_000) => {
    if (!nativeModule) {
      throw new Error('NFC reader is not available in this build')
    }
    return nativeModule.scanRapidPassCard(timeoutMs)
  },
  cancelScan: () => {
    nativeModule?.cancelScan()
  },
  hashEntry: (input: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input),
}
