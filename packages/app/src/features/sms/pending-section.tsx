import { FIAT_CURRENCIES, formatMoney, type FiatCurrency } from '@spendy/core'
import { AccountMark, cn, Icon, PressableScale, Text } from '@spendy/ui'
import { Pressable, View } from 'react-native'

import type { Category, SmsImport } from '../../data/ledger'
import type { Account } from '../accounts/hooks'
import { SectionHeader } from '../home/components'

function formatShortTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Dhaka',
  })
}

function canQuickConfirm(item: SmsImport): boolean {
  if (!item.accountId || !item.amount || item.amount <= 0n || !item.kind) return false
  if (item.kind === 'transfer') {
    return Boolean(item.peerAccountId && item.peerAccountId !== item.accountId)
  }
  return Boolean(item.categoryId)
}

/**
 * Pending SMS transactions awaiting user confirmation (F51, Android-only).
 * Rendered on HomeScreen only when pending items exist.
 */
export function PendingSmsSection({
  items,
  accountsById,
  categoriesById,
  isScanning,
  onScan,
  onReview,
  onQuickConfirm,
  onDismiss,
}: {
  items: SmsImport[]
  accountsById: Map<string, Account>
  categoriesById: Map<string, Category>
  isScanning: boolean
  onScan: () => void
  onReview: (item: SmsImport) => void
  onQuickConfirm: (item: SmsImport) => void
  onDismiss: (item: SmsImport) => void
}) {
  if (items.length === 0) return null

  return (
    <View className="gap-1">
      <SectionHeader
        title={`Pending transactions (${items.length})`}
        actionLabel={isScanning ? 'Scanning…' : 'Scan'}
        onAction={onScan}
      />
      <View className="gap-2.5">
        {items.map((item) => {
          const asset: FiatCurrency = item.asset === 'USD' ? 'USD' : 'BDT'
          const scale = FIAT_CURRENCIES[asset].scale
          const amountLabel =
            item.amount !== null ? formatMoney(item.amount, asset, scale) : '—'
          const account = item.accountId ? accountsById.get(item.accountId) : undefined
          const category = item.categoryId ? categoriesById.get(item.categoryId) : undefined
          const isIncome = item.kind === 'income'
          const isTransfer = item.kind === 'transfer'
          const isNotif = item.sourceType === 'notification'
          const timeLabel = formatShortTime(item.receivedAt)

          const sourceLabel = isNotif ? `${item.senderAddress} (App)` : item.senderAddress
          const subtitleParts = [
            sourceLabel,
            account?.name,
            isTransfer ? 'Transfer' : category?.name,
            timeLabel,
          ].filter(Boolean)

          const quickReady = canQuickConfirm(item)

          return (
            <PressableScale
              key={item.id}
              role="button"
              aria-label={`Review transaction ${item.title ?? item.senderAddress}`}
              onPress={() => onReview(item)}
            >
              <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
                <AccountMark
                  icon={
                    isTransfer
                      ? 'arrow-left-right'
                      : category?.icon ?? account?.icon ?? (isNotif ? 'bell' : 'message-square')
                  }
                  color={category?.color ?? account?.color}
                />

                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-[15px] font-medium" numberOfLines={1}>
                    {item.title ?? item.senderAddress}
                  </Text>
                  <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
                    {subtitleParts.join(' · ')}
                  </Text>
                </View>

                <View className="flex-row items-center gap-1.5">
                  {quickReady ? (
                    <Pressable
                      role="button"
                      aria-label={`Confirm ${item.title ?? 'SMS transaction'}`}
                      onPress={(e) => {
                        e.stopPropagation?.()
                        onQuickConfirm(item)
                      }}
                      className={cn(
                        'h-8 flex-row items-center gap-1 rounded-full px-3 active:opacity-80',
                        isIncome ? 'bg-income' : 'bg-primary',
                      )}
                    >
                      <Icon name="check" size={13} className="text-primary-foreground" />
                      <Text className="text-primary-foreground text-xs font-semibold tabular-nums">
                        {amountLabel}
                      </Text>
                    </Pressable>
                  ) : (
                    <View className="bg-secondary h-8 flex-row items-center rounded-full px-3">
                      <Text className="text-foreground text-xs font-semibold tabular-nums">
                        {amountLabel}
                      </Text>
                    </View>
                  )}

                  <Pressable
                    role="button"
                    aria-label={`Dismiss ${item.title ?? 'SMS transaction'}`}
                    onPress={(e) => {
                      e.stopPropagation?.()
                      onDismiss(item)
                    }}
                    className="h-8 w-8 items-center justify-center rounded-full active:opacity-70"
                  >
                    <Icon name="x" size={16} className="text-muted-foreground" />
                  </Pressable>
                </View>
              </View>
            </PressableScale>
          )
        })}
      </View>
    </View>
  )
}
