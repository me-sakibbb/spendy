import { Icon, Text } from '@spendy/ui'
import * as Updates from 'expo-updates'
import { useEffect, useRef, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const CHECK_INTERVAL_MS = 15 * 60 * 1000

/**
 * Checks for EAS OTA updates in the background on foreground transitions (in addition to
 * expo-updates' default launch check) and offers a non-blocking banner to restart once ready.
 */
export function UpdatePrompt() {
  const { isUpdatePending, downloadedUpdate, isChecking, isDownloading, isRestarting } =
    Updates.useUpdates()
  const insets = useSafeAreaInsets()
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const lastCheckAt = useRef(0)
  const checkingRef = useRef(false)
  const busyRef = useRef(false)
  busyRef.current = isChecking || isDownloading || isUpdatePending

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return

    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      if (checkingRef.current || busyRef.current) return
      const now = Date.now()
      if (now - lastCheckAt.current < CHECK_INTERVAL_MS) return

      lastCheckAt.current = now
      checkingRef.current = true
      void (async () => {
        try {
          const check = await Updates.checkForUpdateAsync()
          if (check.isAvailable) {
            await Updates.fetchUpdateAsync()
          }
        } catch {
          // Offline or transient update-server errors are ignored; next launch will retry.
        } finally {
          checkingRef.current = false
        }
      })()
    })

    return () => sub.remove()
  }, [])

  if (__DEV__ || !Updates.isEnabled || !isUpdatePending) return null

  const updateKey = downloadedUpdate?.updateId ?? downloadedUpdate?.type ?? 'pending'
  if (dismissedKey === updateKey) return null

  const handleReload = () => {
    if (reloading || isRestarting) return
    setReloading(true)
    void Updates.reloadAsync().catch(() => setReloading(false))
  }

  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 items-center px-5"
      style={{ top: insets.top + 8 }}
    >
      <View
        role="status"
        aria-live="polite"
        className="bg-hero border-hero-border min-h-12 w-full max-w-md flex-row items-center gap-3 rounded-lg border px-4 py-2"
      >
        <Icon name="sparkles" size={16} className="text-primary" />
        <Text className="text-hero-foreground flex-1 text-sm">Update ready. Restart to apply.</Text>
        <Pressable
          role="button"
          hitSlop={8}
          disabled={reloading || isRestarting}
          onPress={handleReload}
          className="h-10 justify-center rounded-md px-2 active:opacity-70"
        >
          <Text className="text-primary text-sm font-semibold">
            {reloading || isRestarting ? 'Restarting…' : 'Restart'}
          </Text>
        </Pressable>
        <Pressable
          role="button"
          aria-label="Dismiss update banner"
          hitSlop={8}
          disabled={reloading || isRestarting}
          onPress={() => setDismissedKey(updateKey)}
          className="h-8 w-8 items-center justify-center rounded-md active:opacity-70"
        >
          <Icon name="x" size={16} className="text-hero-foreground opacity-70" />
        </Pressable>
      </View>
    </View>
  )
}
