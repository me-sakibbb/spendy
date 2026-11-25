import { AccountMark, BottomSheet, Button, Chip, cn, Icon, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { AMOUNT_TONE_CLASS } from './amount-tone'
import type { TransactionDetails } from './hooks'

function DetailRow({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: string
  valueClassName?: string
}) {
  return (
    <View className="flex-row gap-4">
      <Text className="text-muted-foreground w-24 text-sm">{label}</Text>
      <Text className={cn('flex-1 text-sm font-medium', valueClassName)}>{value}</Text>
    </View>
  )
}

/**
 * A transaction's details (F9), opened from Activity; Edit and Delete for expense/income and
 * transfers (a transfer's fee row edits and deletes the whole transfer).
 */
export function TransactionDetailsSheet({
  details,
  onClose,
  onEdit,
  onDelete,
}: {
  details: TransactionDetails | null
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const router = useAppRouter()

  return (
    <BottomSheet open={details !== null} onClose={onClose} label="Transaction details">
      {details ? (
        <View className="gap-5">
          <View className="items-center gap-2">
            <AccountMark icon={details.icon} color={details.color} className="h-12 w-12" />
            <Text className="text-muted-foreground text-sm">{details.kindLabel}</Text>
            <Text
              role="heading"
              className={cn(
                'text-[36px] font-bold tabular-nums leading-tight',
                AMOUNT_TONE_CLASS[details.tone],
              )}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {details.amountLabel}
            </Text>
            {details.baseLabel ? (
              <Text className="text-muted-foreground text-sm tabular-nums">
                {details.baseLabel}
              </Text>
            ) : null}
            {details.note ? <Text className="text-center text-base">{details.note}</Text> : null}
          </View>

          <View className="bg-secondary gap-3 rounded-lg p-4">
            {details.contactName ? <DetailRow label="Person" value={details.contactName} /> : null}
            {details.categoryLabel ? (
              <DetailRow label="Category" value={details.categoryLabel} />
            ) : null}
            <DetailRow label="Account" value={details.accountName} />
            {details.peerAmountLabel ? (
              <DetailRow label="Other side" value={details.peerAmountLabel} />
            ) : null}
            {details.rateLabel ? (
              <DetailRow label="Rate" value={details.rateLabel} valueClassName="tabular-nums" />
            ) : null}
            {details.realizedPnlLabel ? (
              <DetailRow
                label="Realized P&L"
                value={details.realizedPnlLabel}
                valueClassName={cn(
                  'tabular-nums font-semibold',
                  details.realizedPnlTone === 'income'
                    ? 'text-income'
                    : details.realizedPnlTone === 'expense'
                      ? 'text-expense'
                      : undefined,
                )}
              />
            ) : null}
            <DetailRow label="Date" value={details.dateLabel} />
            <DetailRow label="Added" value={details.sourceLabel} />
          </View>

          {details.tags.length > 0 ? (
            <View className="flex-row flex-wrap gap-2">
              {details.tags.map((tag) => (
                <Chip key={tag} label={`#${tag}`} disabled />
              ))}
            </View>
          ) : null}

          {details.editable ? (
            <View className="flex-row gap-3">
              <Button variant="secondary" className="flex-1 gap-2" onPress={onDelete}>
                <Icon name="trash" size={18} className="text-destructive" />
                <Text className="text-destructive">Delete</Text>
              </Button>
              <Button className="flex-1 gap-2" onPress={onEdit}>
                <Icon name="pencil" size={18} className="text-primary-foreground" />
                <Text>Edit</Text>
              </Button>
            </View>
          ) : details.splitExpenseId ? (
            <Button
              size="lg"
              className="gap-2"
              onPress={() => {
                const splitId = details.splitExpenseId
                onClose()
                if (splitId) router.push(ROUTES.split(splitId))
              }}
            >
              <Icon name="users" size={18} className="text-primary-foreground" />
              <Text>View split bill</Text>
            </Button>
          ) : details.receivableId ? (
            <Button
              size="lg"
              className="gap-2"
              onPress={() => {
                const recId = details.receivableId
                onClose()
                if (recId) router.push(ROUTES.receivable(recId))
              }}
            >
              <Icon name="hand-coins" size={18} className="text-primary-foreground" />
              <Text>View receivable</Text>
            </Button>
          ) : details.loanId ? (
            <Button
              size="lg"
              className="gap-2"
              onPress={() => {
                const loanId = details.loanId
                onClose()
                if (loanId) router.push(ROUTES.loan(loanId))
              }}
            >
              <Icon name="hand-coins" size={18} className="text-primary-foreground" />
              <Text>View loan</Text>
            </Button>
          ) : (
            <Text className="text-muted-foreground text-center text-sm">
              Balance adjustments come from reconciling an account and can't be edited here.
            </Text>
          )}
        </View>
      ) : null}
    </BottomSheet>
  )
}
