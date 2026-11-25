import type { DeviceSmsMessage, SmsReader } from '@spendy/app'
import { requireOptionalNativeModule } from 'expo'
import * as Crypto from 'expo-crypto'
import { PermissionsAndroid } from 'react-native'

type NativeSpendySmsModule = {
  readInboxSince: (sinceMs: number, limit: number) => Promise<DeviceSmsMessage[]>
  listRecentSenders: (limit: number) => Promise<string[]>
}

const nativeModule = requireOptionalNativeModule<NativeSpendySmsModule>('SpendySms')

async function hasPermission(): Promise<boolean> {
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS)
}

async function requestPermission(): Promise<boolean> {
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: 'Read transactional SMS',
    message:
      'Spendy reads SMS only from the bank or mobile wallet senders you choose to help log transactions.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  })
  return result === PermissionsAndroid.RESULTS.GRANTED
}

export const smsReader: SmsReader = {
  isAvailable: Boolean(nativeModule),
  hasPermission,
  requestPermission,
  readInboxSince: async (sinceMs: number, limit = 200) => {
    if (!nativeModule) return []
    return nativeModule.readInboxSince(sinceMs, limit)
  },
  listRecentSenders: async (limit = 20) => {
    if (!nativeModule) return []
    return nativeModule.listRecentSenders(limit)
  },
  hashSms: (input: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input),
}
