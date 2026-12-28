import { Button, cn, Icon, Text } from '@spendy/ui'
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'

import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useDismissSmsImport, usePendingSmsImports, useReanalyzeSmsImport } from '../sms'
import { TransactionForm } from '../transactions/components'
import { useTransactionEditor } from '../transactions/form-hooks'
import { TransferForm } from '../transfers/components'
import { useTransferEditor } from '../transfers/form-hooks'

/** Quick add, opened by the tab bar's + or Home's quick log (F8, F11, F16). Route /add, outside the tabs. */
export function AddTransactionScreen() {
  const router = useAppRouter()
  // Both forms stay mounted in state, so switching type keeps what was typed in each.
  // Home's quick log opens /add?category=<id> with that category picked.
  // Low-balance alerts open /add?mode=transfer&from=<id>&to=<id> pre-filled in Transfer mode.
  // Pending SMS/notification/connector transactions open /add?smsImportId=<id>.
  const categoryParam = useSearchParam('category')
  const modeParam = useSearchParam('mode')
  const fromParam = useSearchParam('from')
  const toParam = useSearchParam('to')
  const smsImportId = useSearchParam('smsImportId')

  const pendingSms = usePendingSmsImports()
  const dismissSms = useDismissSmsImport()
  const reanalyzeSms = useReanalyzeSmsImport()
  const smsImport = smsImportId
    ? (pendingSms.data?.find((item) => item.id === smsImportId) ?? null)
    : null

  const entry = useTransactionEditor(null, { categoryId: categoryParam, smsImport })
  const transfer = useTransferEditor(null, {
    initialFromAccountId: fromParam,
    initialToAccountId: toParam,
    smsImport,
  })
  const [isTransfer, setIsTransfer] = useState(modeParam === 'transfer')

  const smsModeAppliedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!smsImport) return
    const key = `${smsImport.id}:${smsImport.updatedAt}`
    if (smsModeAppliedRef.current === key) return
    smsModeAppliedRef.current = key
    setIsTransfer(smsImport.kind === 'transfer')
  }, [smsImport])

  const backFallback = smsImportId ? ROUTES.activity : ROUTES.home

  const close = (
    <Pressable
      role="button"
      aria-label="Close"
      hitSlop={8}
      onPress={() => router.back(backFallback)}
      className="-mr-2 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
    >
      <Icon name="x" size={22} className="text-foreground" />
    </Pressable>
  )

  const banner = smsImport ? (
    <View className="bg-secondary/70 border-border gap-2 rounded-lg border px-3.5 py-2.5">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <Icon
            name={
              smsImport.sourceType === 'connector'
                ? 'train-front'
                : smsImport.sourceType === 'notification'
                  ? 'bell'
                  : 'message-square'
            }
            size={14}
            className="text-muted-foreground"
          />
          <Text className="text-muted-foreground text-xs font-medium">
            {smsImport.senderAddress}
            {smsImport.sourceType === 'notification'
              ? ' (App)'
              : smsImport.sourceType === 'connector'
                ? ' (Card)'
                : ''}
          </Text>
        </View>
        <View className="flex-row items-center gap-1">
          {smsImport.rawBody && smsImport.sourceType !== 'connector' ? (
            <Button
              variant="ghost"
              size="sm"
              loading={reanalyzeSms.isPending}
              disabled={dismissSms.isPending}
              onPress={() => reanalyzeSms.mutate(smsImport)}
            >
              <Icon name="sparkles" size={13} className="text-primary" />
              <Text className="text-primary text-xs">Re-analyze</Text>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            loading={dismissSms.isPending}
            disabled={reanalyzeSms.isPending}
            onPress={() => {
              void dismissSms.mutateAsync(smsImport.id).then(() => router.back(ROUTES.activity))
            }}
          >
            <Text className="text-muted-foreground text-xs">Dismiss</Text>
          </Button>
        </View>
      </View>
      {smsImport.rawBody ? (
        <Text className="text-muted-foreground text-xs" numberOfLines={3}>
          {smsImport.rawBody}
        </Text>
      ) : null}
      {smsImport.aiReason || smsImport.aiConfidence ? (
        <View
          className={cn(
            'flex-row items-start gap-2 rounded-md border px-2.5 py-2',
            smsImport.aiConfidence === 'low'
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'bg-card/60 border-border',
          )}
        >
          <Icon
            name="sparkles"
            size={13}
            className={
              smsImport.aiConfidence === 'low'
                ? 'mt-0.5 text-amber-600 dark:text-amber-400'
                : 'text-primary mt-0.5'
            }
          />
          <View className="min-w-0 flex-1 gap-0.5">
            {smsImport.aiConfidence ? (
              <Text
                className={cn(
                  'text-[10px] font-semibold uppercase tracking-wide',
                  smsImport.aiConfidence === 'low'
                    ? 'text-amber-600 dark:text-amber-400'
                    : smsImport.aiConfidence === 'high'
                      ? 'text-income'
                      : 'text-muted-foreground',
                )}
              >
                {smsImport.aiConfidence} confidence
              </Text>
            ) : null}
            {smsImport.aiReason ? (
              <Text className="text-muted-foreground text-xs">{smsImport.aiReason}</Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  ) : null

  return isTransfer ? (
    <TransferForm
      title={smsImport ? 'Pending transaction' : 'New transaction'}
      banner={banner}
      editor={transfer}
      headerAction={close}
      onEntryKind={(kind) => {
        entry.setKind(kind)
        setIsTransfer(false)
      }}
    />
  ) : (
    <TransactionForm
      title={smsImport ? 'Pending transaction' : 'New transaction'}
      banner={banner}
      editor={entry}
      headerAction={close}
      onTransfer={() => setIsTransfer(true)}
    />
  )
}
