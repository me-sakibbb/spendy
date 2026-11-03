import type { Haptics } from '@spendy/app'
import * as ExpoHaptics from 'expo-haptics'

/** Haptic feedback for shared screens; failures (no vibrator) are ignored. */
export const haptics: Haptics = {
  tap: () => void ExpoHaptics.selectionAsync().catch(() => undefined),
  success: () =>
    void ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success).catch(
      () => undefined,
    ),
}
