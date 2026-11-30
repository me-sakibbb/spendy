import {
  ACTIVITY_KINDS,
  ACTIVITY_KIND_LABELS,
  FIAT_CURRENCIES,
  parseAmount,
  toTypedAmount,
  type ActivityKind,
  type EntryKind,
  type FiatCurrency,
} from '@spendy/core'
import {
  BottomSheet,
  Button,
  Chip,
  Field,
  Input,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import type { SmsImport } from '../../data/ledger'
import type { Account } from '../accounts/hooks'
import { useAutoCategory, type Categories } from '../categories/hooks'
import type { ConfirmSmsInput } from './hooks'

/**
 * Edit & confirm sheet for a pending SMS transaction (F51).
 */
export function ReviewSmsSheet({
  item,
  accounts,
  categories,
  isConfirming,
  isDismissing,
  onClose,
  onConfirm,
  onDismiss,
}: {
  item: SmsImport | null
  accounts: Account[]
  categories: Categories | undefined
  isConfirming: boolean
  isDismissing: boolean
  onClose: () => void
  onConfirm: (input: ConfirmSmsInput) => void
  onDismiss: (id: string) => void
}) {
  const liveAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          !a.archived &&
          (a.asset === 'BDT' || a.asset === 'USD' || a.id === item?.accountId),
      ),
    [accounts, item?.accountId],
  )

  const [kind, setKind] = useState<ActivityKind>('expense')
  const [accountId, setAccountId] = useState<string>('')
  const [peerAccountId, setPeerAccountId] = useState<string>('')
  const [amountText, setAmountText] = useState('')
  const [feeText, setFeeText] = useState('')
  const [title, setTitle] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [categoryMode, setCategoryMode] = useState<'initial' | 'auto' | 'manual'>('initial')
  const [isResolvingCategory, setIsResolvingCategory] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item) return
    const asset: FiatCurrency = item.asset === 'USD' ? 'USD' : 'BDT'
    const scale = FIAT_CURRENCIES[asset].scale
    setKind(item.kind ?? 'expense')
    setAccountId(item.accountId ?? liveAccounts[0]?.id ?? '')
    setPeerAccountId(item.peerAccountId ?? '')
    setAmountText(item.amount !== null ? toTypedAmount(item.amount, scale) : '')
    setFeeText(item.fee > 0n ? toTypedAmount(item.fee, scale) : '')
    setTitle(item.title ?? '')
    setCategoryId(item.categoryId)
    setCategoryMode('initial')
    setIsResolvingCategory(false)
    setError(null)
  }, [item, liveAccounts])

  const selectedAccount = liveAccounts.find((a) => a.id === accountId)
  const asset: FiatCurrency = selectedAccount?.asset === 'USD' ? 'USD' : 'BDT'
  const scale = FIAT_CURRENCIES[asset].scale

  const autoKind: EntryKind = kind === 'income' ? 'income' : 'expense'
  const auto = useAutoCategory(
    title,
    autoKind,
    Boolean(item) && kind !== 'transfer' && categoryMode === 'auto',
  )

  const flatCategories = useMemo(() => {
    if (!categories || kind === 'transfer') return []
    const groups = categories.groups[kind]
    return groups.flatMap((g) => [g.parent, ...g.children])
  }, [categories, kind])

  useEffect(() => {
    if (kind === 'transfer' || categoryMode !== 'auto') return
    if (!auto.isDetecting && auto.status === 'ai' && auto.categoryId) {
      setCategoryId(auto.categoryId)
    }
  }, [kind, categoryMode, auto.isDetecting, auto.status, auto.categoryId])

  useEffect(() => {
    if (kind === 'transfer') return
    if (categoryId && flatCategories.some((c) => c.id === categoryId)) return
    setCategoryId(flatCategories[0]?.id ?? null)
  }, [categoryId, flatCategories, kind])

  const busy = isConfirming || isDismissing || isResolvingCategory

  const handleConfirm = async () => {
    if (!item) return
    const parsedAmount = parseAmount(amountText.trim().replace(/,/g, ''), scale)
    if (!parsedAmount || parsedAmount <= 0n) {
      setError('Enter a valid amount')
      return
    }
    const cleanedFee = feeText.trim().replace(/,/g, '')
    const parsedFee = cleanedFee ? parseAmount(cleanedFee, scale) : 0n
    if (parsedFee === null || parsedFee < 0n) {
      setError('Enter a valid fee')
      return
    }
    if (!accountId) {
      setError('Pick an account')
      return
    }
    if (kind === 'transfer' && (!peerAccountId || peerAccountId === accountId)) {
      setError('Pick a different destination/source account for the transfer')
      return
    }

    let resolvedCategoryId = categoryId
    if (kind !== 'transfer' && categoryMode === 'auto' && auto.isDetecting) {
      setIsResolvingCategory(true)
      try {
        const picked = await auto.resolveNow(title, autoKind)
        if (picked && flatCategories.some((c) => c.id === picked)) {
          resolvedCategoryId = picked
          setCategoryId(picked)
        }
      } finally {
        setIsResolvingCategory(false)
      }
    }

    if (kind !== 'transfer' && !resolvedCategoryId) {
      setError('Pick a category')
      return
    }

    onConfirm({
      item,
      kind,
      accountId,
      peerAccountId: kind === 'transfer' ? peerAccountId : null,
      amount: parsedAmount,
      fee: parsedFee,
      title: title.trim() || 'SMS Transaction',
      categoryId: kind === 'transfer' ? null : resolvedCategoryId,
      occurredAt: item.receivedAt,
    })
  }

  return (
    <BottomSheet
      open={Boolean(item)}
      onClose={() => {
        if (!busy) onClose()
      }}
      label="Review transaction"
    >
      {item ? (
        <View className="gap-4">
          <View className="gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              Review transaction
            </Text>
            <Text className="text-muted-foreground text-xs">
              From {item.senderAddress} ({item.sourceType === 'notification' ? 'App' : 'SMS'}) ·{' '}
              {item.parseMethod === 'ai' ? 'Smart AI' : 'On-device'}
            </Text>
          </View>

          {item.rawBody ? (
            <View className="bg-secondary/60 border-border rounded-lg border p-3">
              <Text className="text-muted-foreground text-xs leading-4">{item.rawBody}</Text>
            </View>
          ) : null}

          <SegmentedControl
            options={ACTIVITY_KINDS.map((k) => ({ value: k, label: ACTIVITY_KIND_LABELS[k] }))}
            value={kind}
            onChange={(nextKind) => {
              setKind(nextKind)
              if (nextKind !== 'transfer' && categories) {
                const nextList = categories.groups[nextKind].flatMap((g) => [
                  g.parent,
                  ...g.children,
                ])
                if (!categoryId || !nextList.some((c) => c.id === categoryId)) {
                  if (title.trim().length >= 2) setCategoryMode('auto')
                }
              }
            }}
          />

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Field label={`Amount (${asset})`}>
                <Input
                  value={amountText}
                  onChangeText={setAmountText}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                />
              </Field>
            </View>
            <View className="flex-1">
              <Field label="Fee (optional)">
                <Input
                  value={feeText}
                  onChangeText={setFeeText}
                  keyboardType="decimal-pad"
                  placeholder="0"
                />
              </Field>
            </View>
          </View>

          <Field label="Title / Note">
            <Input
              value={title}
              onChangeText={(next) => {
                setTitle(next)
                if (categoryMode !== 'manual') setCategoryMode('auto')
              }}
              placeholder="e.g. Shwapno Groceries"
              maxLength={120}
            />
          </Field>

          <Field label={kind === 'transfer' ? 'Primary account' : 'Account'}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {liveAccounts.map((acct) => (
                  <Chip
                    key={acct.id}
                    label={`${acct.name} (${acct.asset})`}
                    selected={accountId === acct.id}
                    onPress={() => setAccountId(acct.id)}
                  />
                ))}
              </View>
            </ScrollView>
          </Field>

          {kind === 'transfer' ? (
            <Field label={item.transferDirection === 'in' ? 'From account' : 'To account'}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {liveAccounts
                    .filter((a) => a.id !== accountId)
                    .map((acct) => (
                      <Chip
                        key={acct.id}
                        label={`${acct.name} (${acct.asset})`}
                        selected={peerAccountId === acct.id}
                        onPress={() => setPeerAccountId(acct.id)}
                      />
                    ))}
                </View>
              </ScrollView>
            </Field>
          ) : (
            <Field label={categoryMode === 'auto' && auto.isDetecting ? 'Category · Detecting…' : 'Category'}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {flatCategories.map((cat) => (
                    <Chip
                      key={cat.id}
                      label={cat.name}
                      selected={categoryId === cat.id}
                      onPress={() => {
                        setCategoryId(cat.id)
                        setCategoryMode('manual')
                      }}
                    />
                  ))}
                </View>
              </ScrollView>
            </Field>
          )}

          {error ? <Text className="text-destructive text-sm">{error}</Text> : null}

          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={isConfirming || isResolvingCategory}
              loading={isDismissing}
              onPress={() => onDismiss(item.id)}
            >
              <Text>Dismiss</Text>
            </Button>
            <Button
              className="flex-[2]"
              disabled={isDismissing}
              loading={isConfirming || isResolvingCategory}
              onPress={() => void handleConfirm()}
            >
              <Text>Confirm &amp; Save</Text>
            </Button>
          </View>
        </View>
      ) : null}
    </BottomSheet>
  )
}
