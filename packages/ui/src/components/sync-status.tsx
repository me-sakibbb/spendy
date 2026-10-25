import { View } from 'react-native'

import { Icon } from './icon'
import { Text } from './text'

type SyncState = 'synced' | 'pending' | 'offline'

type SyncStatusProps = {
  status: SyncState
  /** Changes waiting to upload; shown while pending or offline. */
  pendingCount?: number
}

const LABELS: Record<SyncState, string> = {
  synced: 'All changes synced',
  pending: 'Syncing changes',
  offline: 'Offline, changes saved on this device',
}

/** Offline-sync indicator for the top bar (F12, Android only). */
function SyncStatus({ status, pendingCount = 0 }: SyncStatusProps) {
  return (
    <View
      role="status"
      aria-label={LABELS[status]}
      className="h-11 min-w-11 flex-row items-center justify-center gap-1"
    >
      <Icon
        name={status === 'offline' ? 'cloud-off' : 'cloud'}
        size={20}
        className={status === 'synced' ? 'text-muted-foreground' : 'text-foreground'}
      />
      {status !== 'synced' && pendingCount > 0 ? (
        <Text className="text-[13px] font-medium tabular-nums">{pendingCount}</Text>
      ) : null}
    </View>
  )
}

export { SyncStatus }
export type { SyncState, SyncStatusProps }
