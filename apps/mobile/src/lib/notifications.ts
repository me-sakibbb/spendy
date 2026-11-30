import type { DeviceAppNotification, InstalledApp, NotificationReader } from '@spendy/app'
import { requireOptionalNativeModule } from 'expo'
import * as Crypto from 'expo-crypto'

type NativeSpendyNotificationModule = {
  hasPermission: () => Promise<boolean>
  openPermissionSettings: () => Promise<boolean>
  setWatchedPackages: (packages: string[]) => Promise<void>
  listInstalledApps: () => Promise<InstalledApp[]>
  readQueuedNotifications: (sinceMs: number, limit: number) => Promise<DeviceAppNotification[]>
}

const nativeModule =
  requireOptionalNativeModule<NativeSpendyNotificationModule>('SpendyNotification')

export const notificationReader: NotificationReader = {
  isAvailable: Boolean(nativeModule),
  hasPermission: async () => {
    if (!nativeModule) return false
    return nativeModule.hasPermission()
  },
  openPermissionSettings: async () => {
    if (!nativeModule) return false
    return nativeModule.openPermissionSettings()
  },
  setWatchedPackages: async (packages: string[]) => {
    if (!nativeModule) return
    await nativeModule.setWatchedPackages(packages)
  },
  listInstalledApps: async () => {
    if (!nativeModule) return []
    return nativeModule.listInstalledApps()
  },
  readQueuedNotifications: async (sinceMs: number, limit = 200) => {
    if (!nativeModule) return []
    return nativeModule.readQueuedNotifications(sinceMs, limit)
  },
  hashNotification: (input: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input),
}
