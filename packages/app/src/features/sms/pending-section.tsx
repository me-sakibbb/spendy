import { FIAT_CURRENCIES, formatMoney, type FiatCurrency } from '@spendy/core'
import { AccountMark, cn, Icon, PressableScale, Text } from '@spendy/ui'
import { Pressable, View } from 'react-native'

import type { Category, Contact, SmsImport } from '../../data/ledger'
import type { Account } from '../accounts/hooks'
import { SectionHeader } from '../home/components'
import type { LoanView } from '../loans/hooks'
import type { ReceivableView } from '../receivables/hooks'
import type { RecurringRuleItem } from '../recurring'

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
  if (item.aiConfidence === 'low') return false
  if (!item.accountId || !item.amount || item.amount <= 0n || !item.kind) return false
  if (item.kind === 'transfer') {
    return Boolean(item.peerAccountId && item.peerAccountId !== item.accountId)
  }
  if (item.kind === 'loan_repayment') return Boolean(item.loanId)
  if (item.kind === 'loan') return Boolean(item.contactId && item.loanDirection)
  if (item.kind === 'receivable_receipt' || item.kind === 'disbursement') {
    return Boolean(item.receivableId)
  }
  if (item.recurringRuleId) return true
  return Boolean(item.categoryId)
}

/**
 * Pending SMS/app-notification transactions awaiting user confirmation (F51, Android-only).
 * Rendered on HomeScreen only when pending items exist.
 */
export function PendingSmsSection({
  items,
  accountsById,
  categoriesById,
  loansById,
  contactsById,
  receivablesById,
  recurringById,
  isScanning,
  embedded = false,
  hideAmounts = false,
  onScan,
  onReview,
  onQuickConfirm,
  onDismiss,
}: {
  items: SmsImport[]
  accountsById: Map<string, Account>
  categoriesById: Map<string, Category>
  loansById?: Map<string, LoanView>
  contactsById?: Map<string, Contact>
  receivablesById?: Map<string, ReceivableView>
  recurringById?: Map<string, RecurringRuleItem>
  isScanning: boolean
  embedded?: boolean
  hideAmounts?: boolean
  onScan: () => void
  onReview: (item: SmsImport) => void
  onQuickConfirm: (item: SmsImport) => void
  onDismiss: (item: SmsImport) => void
}) {
  if (items.length === 0) return null

  return (
    <View className={cn('gap-1', embedded && 'mb-1.5')}>
      {embedded ? (
        <View className="flex-row items-center justify-between py-1">
          <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            Pending ({items.length})
          </Text>
          <Pressable
            onPress={onScan}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isScanning ? 'Scanning' : 'Scan for pending transactions'}
          >
            <Text className="text-link text-xs font-medium">
              {isScanning ? 'Scanning…' : 'Scan'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <SectionHeader
          title={`Pending transactions (${items.length})`}
          actionLabel={isScanning ? 'Scanning…' : 'Scan'}
          onAction={onScan}
        />
      )}
      <View className="gap-2.5">
        {items.map((item) => {
          const asset: FiatCurrency = item.asset === 'USD' ? 'USD' : 'BDT'
          const scale = FIAT_CURRENCIES[asset].scale
          const amountLabel = hideAmounts
            ? '৳ ••••'
            : item.amount !== null
              ? formatMoney(item.amount, asset, scale)
              : '—'
          const account = item.accountId ? accountsById.get(item.accountId) : undefined
          const peerAccount = item.peerAccountId ? accountsById.get(item.peerAccountId) : undefined
          const category = item.categoryId ? categoriesById.get(item.categoryId) : undefined
          const loan = item.loanId ? loansById?.get(item.loanId) : undefined
          const contact = item.contactId ? contactsById?.get(item.contactId) : undefined
          const receivable = item.receivableId ? receivablesById?.get(item.receivableId) : undefined
          const recurring = item.recurringRuleId
            ? recurringById?.get(item.recurringRuleId)
            : undefined

          const isIncome =
            item.kind === 'income' ||
            item.kind === 'receivable_receipt' ||
            (item.kind === 'loan_repayment' && loan?.direction === 'lent') ||
            (item.kind === 'loan' && item.loanDirection === 'borrowed')
          const isTransfer = item.kind === 'transfer'
          const isNotif = item.sourceType === 'notification'
          const isConnector = item.sourceType === 'connector'
          const timeLabel = formatShortTime(item.receivedAt)

          let typeLabel: string | undefined = category?.name
          let iconName =
            category?.icon ??
            account?.icon ??
            (isConnector ? 'train-front' : isNotif ? 'bell' : 'message-square')

          if (isTransfer) {
            iconName = 'arrow-left-right'
            typeLabel = peerAccount
              ? item.transferDirection === 'in'
                ? `← ${peerAccount.name}`
                : `→ ${peerAccount.name}`
              : 'Transfer'
          } else if (item.kind === 'loan_repayment') {
            iconName = 'hand-coins'
            typeLabel = loan ? `Loan repay · ${loan.contactName}` : 'Loan repay'
          } else if (item.kind === 'loan') {
            iconName = 'hand-coins'
            const dirLabel = item.loanDirection === 'borrowed' ? 'Borrowed from' : 'Lent to'
            typeLabel = contact ? `${dirLabel} ${contact.name}` : 'Loan'
          } else if (item.kind === 'receivable_receipt') {
            iconName = 'receipt'
            typeLabel = receivable ? `Receivable · ${receivable.title}` : 'Receivable'
          } else if (item.kind === 'disbursement') {
            iconName = 'arrow-up-right'
            const disbItem =
              receivable && item.disbursementItemId
                ? receivable.items.find((it) => it.id === item.disbursementItemId)
                : undefined
            typeLabel = receivable
              ? disbItem
                ? `Disburse · ${disbItem.recipientName} (${receivable.title})`
                : `Disburse · ${receivable.title}`
              : 'Disbursement'
          } else if (recurring) {
            iconName = 'repeat'
            typeLabel = `Recurring · ${recurring.note}`
          }

          const sourceLabel = isNotif
            ? `${item.senderAddress} (App)`
            : isConnector
              ? `${item.senderAddress} (Card)`
              : item.senderAddress
          const subtitleParts = [sourceLabel, account?.name, typeLabel, timeLabel].filter(Boolean)
          const quickReady = canQuickConfirm(item)
          const isLowConfidence = item.aiConfidence === 'low'
          const aiHint = isLowConfidence
            ? item.aiReason
              ? `Low confidence · ${item.aiReason}`
              : 'Low confidence · Tap to review'
            : item.aiReason

          return (
            <PressableScale
              key={item.id}
              role="button"
              aria-label={`Review transaction ${item.title ?? item.senderAddress}`}
              onPress={() => onReview(item)}
            >
              <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
                <AccountMark icon={iconName} color={category?.color ?? account?.color} />

                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-[15px] font-medium" numberOfLines={1}>
                    {item.title ?? item.senderAddress}
                  </Text>
                  <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
                    {subtitleParts.join(' · ')}
                  </Text>
                  {aiHint ? (
                    <Text
                      className={cn(
                        'text-[11px]',
                        isLowConfidence
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-muted-foreground/80',
                      )}
                      numberOfLines={1}
                    >
                      {aiHint}
                    </Text>
                  ) : null}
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
