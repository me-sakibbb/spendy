import { Modal, Pressable, View } from 'react-native'

import { Button } from './button'
import { Text } from './text'

type ConfirmDialogProps = {
  open: boolean
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * In-app confirmation (RN Modal, also on web through react-native-web), used instead of
 * browser dialogs, which block the page.
 */
function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
  loading,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      transparent
      visible={open}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onCancel}
    >
      <View className="flex-1 items-center justify-center px-5">
        <Pressable
          aria-label="Close"
          className="absolute inset-0 bg-black/50"
          onPress={loading ? undefined : onCancel}
        />
        <View
          role="alertdialog"
          aria-modal
          className="bg-card border-border w-full max-w-sm gap-4 rounded-xl border p-5"
        >
          <View className="gap-2">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              {title}
            </Text>
            {message ? <Text className="text-muted-foreground">{message}</Text> : null}
          </View>
          <View className="flex-row gap-3">
            <Button variant="secondary" className="flex-1" onPress={onCancel} disabled={loading}>
              <Text>{cancelLabel}</Text>
            </Button>
            <Button
              variant={destructive ? 'destructive' : 'default'}
              className="flex-1"
              onPress={onConfirm}
              loading={loading}
            >
              <Text>{confirmLabel}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  )
}

export { ConfirmDialog }
export type { ConfirmDialogProps }
