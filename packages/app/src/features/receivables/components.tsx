import {
  formatMoney,
  parseAmount,
  parseOptionalFee,
  proRataReceiptSplit,
  uuidv7,
  type ReceivableDueState,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  cn,
  Field,
  Icon,
  Input,
  PressableScale,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import type { Contact, DisbursementItemDraft, LedgerRepository } from '../../data/ledger'
import { useHaptics, useServices } from '../../provider/services'
import type { Account } from '../accounts/hooks'
import { FormError } from '../auth/components'
import { ContactEditorSheet } from '../contacts/components'
import { AccountChips } from '../transactions/components'
import { useRecordDisbursement, useRecordReceipt, type ReceivableView } from './hooks'

export function ReceivableDueBadge({
  state,
  label,
}: {
  state: ReceivableDueState
  label: string | null
}) {
  if (!label) return null
  const urgent = state === 'overdue' || state === 'due_today'
  const soon = state === 'due_soon'
  return (
    <View
      className={cn(
        'flex-row items-center gap-1 self-start rounded-full px-2.5 py-1',
        urgent ? 'bg-destructive/15' : soon ? 'bg-primary/15' : 'bg-secondary',
      )}
    >
      <Icon
        name={urgent ? 'alert-circle' : 'clock'}
        size={12}
        className={urgent ? 'text-destructive' : soon ? 'text-link' : 'text-muted-foreground'}
      />
      <Text
        className={cn(
          'text-xs font-medium',
          urgent ? 'text-destructive' : soon ? 'text-link' : 'text-muted-foreground',
        )}
      >
        {label}
      </Text>
    </View>
  )
}

export function ReceivableSummaryStrip({
  expectedNetLabel,
  expectedGrossLabel,
  hasGrossDifference,
  toDisburseLabel,
  preDisbursedLabel,
  hasToDisburse,
  hasPreDisbursed,
}: {
  expectedNetLabel: string
  expectedGrossLabel: string
  hasGrossDifference: boolean
  toDisburseLabel: string
  preDisbursedLabel: string
  hasToDisburse: boolean
  hasPreDisbursed: boolean
}) {
  const hasRightStats = hasGrossDifference || hasToDisburse || hasPreDisbursed

  return (
    <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
      <View className="gap-0.5">
        <Text className="text-muted-foreground text-xs">Expecting (net)</Text>
        <Text className="text-income text-2xl font-bold tabular-nums">{expectedNetLabel}</Text>
      </View>
      {hasRightStats ? (
        <View className="items-end gap-1">
          {hasGrossDifference ? (
            <View className="flex-row items-baseline gap-1.5">
              <Text className="text-muted-foreground text-[11px]">Gross</Text>
              <Text className="text-foreground text-xs font-semibold tabular-nums">
                {expectedGrossLabel}
              </Text>
            </View>
          ) : null}
          {hasToDisburse ? (
            <View className="flex-row items-baseline gap-1.5">
              <Text className="text-muted-foreground text-[11px]">To disburse</Text>
              <Text className="text-expense text-xs font-semibold tabular-nums">
                {toDisburseLabel}
              </Text>
            </View>
          ) : null}
          {hasPreDisbursed ? (
            <View className="flex-row items-baseline gap-1.5">
              <Text className="text-muted-foreground text-[11px]">Pre-disbursed</Text>
              <Text className="text-link text-xs font-semibold tabular-nums">
                {preDisbursedLabel}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

export function ReceivableCard({ item, onPress }: { item: ReceivableView; onPress: () => void }) {
  const isSettled = item.status === 'settled'
  const isFullyReceived = item.remainingToReceive === 0n
  const hasDisbursement = item.plannedDisbursement > 0n
  const isFullyDisbursed = hasDisbursement && item.remainingToDisburse === 0n
  const isPreDisbursed = item.preDisbursedAdvance > 0n
  const isOverDisbursed = item.overDisbursedAmount > 0n
  const showReceiveProgress = !isFullyReceived
  const showDisburseProgress = hasDisbursement && !isFullyDisbursed
  const netIncomeLabel = item.effectiveNetIncomeLabel
  const recPct = Math.round(item.receiveProgress * 100)
  const disbPct = Math.round(item.disburseProgress * 100)
  const hasBadges =
    Boolean(item.dueLabel) ||
    item.netDisbursementBalance !== 0n ||
    isFullyReceived ||
    isFullyDisbursed ||
    isPreDisbursed ||
    isOverDisbursed ||
    isSettled

  return (
    <PressableScale
      onPress={onPress}
      className={cn('bg-card border-border gap-3 rounded-xl border p-4', isSettled && 'opacity-75')}
    >
      <View className="flex-row items-center gap-3">
        <AccountMark icon={item.categoryIcon} color={item.categoryColor} />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-base font-semibold" numberOfLines={1}>
              {item.title}
            </Text>
            {item.asset !== 'BDT' ? (
              <View className="bg-secondary rounded px-1.5 py-0.5">
                <Text className="text-muted-foreground text-[10px] font-semibold">
                  {item.asset}
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-muted-foreground text-xs" numberOfLines={1}>
            {item.payerLabel} · {item.categoryName}
          </Text>
        </View>
        <View className="items-end gap-0.5">
          <Text
            className={cn(
              'text-base font-bold tabular-nums',
              item.effectiveNetIncome < 0n ? 'text-expense' : 'text-income',
            )}
          >
            {netIncomeLabel}
          </Text>
          {item.plannedDisbursement > 0n ? (
            <Text className="text-muted-foreground text-[11px] tabular-nums">
              Gross {item.expectedLabel}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Dual progress indicators */}
      {showReceiveProgress || showDisburseProgress ? (
        <View className="gap-1.5">
          {showReceiveProgress ? (
            <>
              <View className="flex-row items-center justify-between">
                <Text className="text-muted-foreground text-xs tabular-nums">
                  Received {item.receivedGrossLabel} of {item.expectedLabel}
                </Text>
                <Text className="text-muted-foreground text-xs tabular-nums">{recPct}%</Text>
              </View>
              <View className="bg-secondary h-1.5 overflow-hidden rounded-full">
                <View className="bg-primary h-full rounded-full" style={{ width: `${recPct}%` }} />
              </View>
            </>
          ) : null}

          {showDisburseProgress ? (
            <>
              <View
                className={cn(
                  'flex-row items-center justify-between',
                  showReceiveProgress && 'mt-1',
                )}
              >
                <Text className="text-muted-foreground text-xs tabular-nums">
                  Disbursed {item.disbursedTotalLabel} of {item.plannedDisbursementLabel}
                </Text>
                <Text className="text-muted-foreground text-xs tabular-nums">{disbPct}%</Text>
              </View>
              <View className="bg-secondary h-1.5 overflow-hidden rounded-full">
                <View
                  className="bg-foreground/70 h-full rounded-full"
                  style={{ width: `${disbPct}%` }}
                />
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      {hasBadges ? (
        <View className="flex-row flex-wrap items-center gap-2">
          <ReceivableDueBadge state={item.dueState} label={item.dueLabel} />
          {isFullyReceived ? (
            <View className="bg-primary/15 flex-row items-center gap-1 rounded-full px-2.5 py-1">
              <Icon name="check-circle-2" size={12} className="text-link" />
              <Text className="text-link text-xs font-medium">Received</Text>
            </View>
          ) : null}
          {isFullyDisbursed && !isPreDisbursed && !isOverDisbursed ? (
            <View className="bg-primary/15 flex-row items-center gap-1 rounded-full px-2.5 py-1">
              <Icon name="check-circle-2" size={12} className="text-link" />
              <Text className="text-link text-xs font-medium">Disbursed</Text>
            </View>
          ) : null}
          {item.netDisbursementBalance > 0n ? (
            <View className="bg-expense/10 rounded-full px-2.5 py-1">
              <Text className="text-expense text-xs font-medium tabular-nums">
                To disburse {item.netDisbursementLabel}
              </Text>
            </View>
          ) : null}
          {isPreDisbursed ? (
            <View className="bg-primary/15 rounded-full px-2.5 py-1">
              <Text className="text-link text-xs font-medium tabular-nums">
                Pre-disbursed: {item.preDisbursedLabel}
              </Text>
            </View>
          ) : null}
          {isOverDisbursed ? (
            <View className="bg-expense/10 rounded-full px-2.5 py-1">
              <Text className="text-expense text-xs font-medium tabular-nums">
                Over-disbursed: {item.overDisbursedLabel}
              </Text>
            </View>
          ) : null}
          {isSettled ? (
            <View className="bg-secondary flex-row items-center gap-1 rounded-full px-2.5 py-1">
              <Icon name="check-circle-2" size={12} className="text-link" />
              <Text className="text-link text-xs font-medium">Settled</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  )
}

export type DisbursementEditorItem = {
  id: string
  contactId: string | null
  recipientName: string
  amountStr: string
  dueAt: Date | null
}

/**
 * Reusable Disbursement Editor supporting Lump sum OR By-person itemized recipients.
 * Used in both ReceivableFormScreen and Quick Add Income (Direct Disbursement).
 */
export function DisbursementEditor({
  asset,
  scale,
  totalMinor,
  contacts,
  mode,
  onModeChange,
  lumpAmount,
  onLumpAmountChange,
  lumpName,
  onLumpNameChange,
  items,
  onItemsChange,
}: {
  asset: string
  scale: number
  totalMinor: bigint
  contacts: Contact[]
  mode: 'lump' | 'itemized'
  onModeChange: (m: 'lump' | 'itemized') => void
  lumpAmount: string
  onLumpAmountChange: (v: string) => void
  lumpName: string
  onLumpNameChange: (v: string) => void
  items: DisbursementEditorItem[]
  onItemsChange: (next: DisbursementEditorItem[]) => void
}) {
  const { randomBytes } = useServices()
  const [newContactOpen, setNewContactOpen] = useState(false)
  const liveContacts = useMemo(() => contacts.filter((c) => !c.deleted), [contacts])

  const plannedTotal = useMemo(() => {
    if (mode === 'lump') {
      return parseAmount(lumpAmount.trim().replace(/,/g, ''), scale) ?? 0n
    }
    let sum = 0n
    for (const it of items) {
      sum += parseAmount(it.amountStr.trim().replace(/,/g, ''), scale) ?? 0n
    }
    return sum
  }, [mode, lumpAmount, items, scale])

  const netIncome = totalMinor > plannedTotal ? totalMinor - plannedTotal : 0n

  function addItem(contact?: Contact) {
    onItemsChange([
      ...items,
      {
        id: uuidv7(randomBytes(10)),
        contactId: contact?.id ?? null,
        recipientName: contact?.name ?? '',
        amountStr: '',
        dueAt: null,
      },
    ])
  }

  function updateItem(id: string, patch: Partial<DisbursementEditorItem>) {
    onItemsChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)))
  }

  function updateItemName(id: string, name: string) {
    const normalized = name.trim().toLowerCase()
    const exactMatch = normalized
      ? liveContacts.find((c) => c.name.trim().toLowerCase() === normalized)
      : undefined
    updateItem(id, {
      recipientName: name,
      contactId: exactMatch?.id ?? null,
    })
  }

  function removeItem(id: string) {
    onItemsChange(items.filter((it) => it.id !== id))
  }

  const lumpExactMatch = useMemo(() => {
    const normalized = lumpName.trim().toLowerCase()
    return normalized
      ? liveContacts.find((c) => c.name.trim().toLowerCase() === normalized)
      : undefined
  }, [lumpName, liveContacts])

  return (
    <View className="gap-3">
      <SegmentedControl<'lump' | 'itemized'>
        label="Disbursement mode"
        options={[
          { value: 'lump', label: 'Lump sum' },
          { value: 'itemized', label: 'By person' },
        ]}
        value={mode}
        onChange={onModeChange}
      />

      {mode === 'lump' ? (
        <View className="gap-3">
          <Field label={`Amount to disburse (${asset})`}>
            <Input
              value={lumpAmount}
              onChangeText={onLumpAmountChange}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </Field>
          <Field
            label="Recipient (optional)"
            hint={
              lumpName.trim() && !lumpExactMatch
                ? `Will create "${lumpName.trim()}" as a new contact`
                : undefined
            }
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2 pb-2"
            >
              <Chip
                label="+ New person"
                onPress={() => setNewContactOpen(true)}
                leading={<Icon name="user-plus" size={14} className="text-link" />}
              />
              {liveContacts.map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  selected={lumpExactMatch?.id === c.id}
                  onPress={() => onLumpNameChange(c.name)}
                />
              ))}
            </ScrollView>
            <Input
              value={lumpName}
              onChangeText={onLumpNameChange}
              placeholder="Pick a contact or type a name"
              maxLength={80}
            />
          </Field>
        </View>
      ) : (
        <View className="gap-2.5">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            <Chip
              label="+ New person"
              onPress={() => setNewContactOpen(true)}
              leading={<Icon name="user-plus" size={14} className="text-link" />}
            />
            {liveContacts.map((c) => {
              const alreadyAdded = items.some((it) => it.contactId === c.id)
              return (
                <Chip
                  key={c.id}
                  label={c.name}
                  selected={alreadyAdded}
                  onPress={() => {
                    if (!alreadyAdded) addItem(c)
                  }}
                />
              )
            })}
          </ScrollView>

          {items.map((it, idx) => {
            const q = it.recipientName.trim().toLowerCase()
            const suggestions =
              !it.contactId && q.length > 0
                ? liveContacts.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 5)
                : []
            return (
              <View
                key={it.id}
                className={cn('gap-2', idx < items.length - 1 && 'border-border border-b pb-3')}
              >
                <View className="flex-row items-center gap-2">
                  <View className="min-w-0 flex-1">
                    <Input
                      value={it.recipientName}
                      onChangeText={(v) => updateItemName(it.id, v)}
                      placeholder={`Recipient ${idx + 1}`}
                      maxLength={80}
                    />
                  </View>
                  <View className="w-28">
                    <Input
                      value={it.amountStr}
                      onChangeText={(v) => updateItem(it.id, { amountStr: v })}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <Pressable
                    onPress={() => removeItem(it.id)}
                    hitSlop={8}
                    aria-label="Remove recipient"
                    className="h-8 w-8 items-center justify-center rounded-md active:opacity-70"
                  >
                    <Icon name="x" size={16} className="text-muted-foreground" />
                  </Pressable>
                </View>

                {suggestions.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerClassName="gap-1.5"
                  >
                    {suggestions.map((c) => (
                      <Chip
                        key={c.id}
                        label={c.name}
                        onPress={() =>
                          updateItem(it.id, { contactId: c.id, recipientName: c.name })
                        }
                      />
                    ))}
                  </ScrollView>
                ) : !it.contactId && it.recipientName.trim().length > 0 ? (
                  <Text className="text-muted-foreground text-[11px]">
                    Will create “{it.recipientName.trim()}” as a new contact
                  </Text>
                ) : null}
              </View>
            )
          })}

          <Button variant="secondary" size="sm" onPress={() => addItem()} className="gap-1.5">
            <Icon name="plus" size={16} className="text-foreground" />
            <Text>Add recipient</Text>
          </Button>
        </View>
      )}

      {totalMinor > 0n ? (
        <View className="bg-secondary/70 flex-row items-center justify-between rounded-lg px-3.5 py-2.5">
          <Text className="text-muted-foreground text-xs">
            Your net income:{' '}
            <Text className="text-income font-semibold tabular-nums">
              {formatMoney(netIncome, asset, scale)}
            </Text>
          </Text>
          <Text className="text-muted-foreground text-xs">
            Disburse:{' '}
            <Text className="text-foreground font-semibold tabular-nums">
              {formatMoney(plannedTotal, asset, scale)}
            </Text>
          </Text>
        </View>
      ) : null}

      <ContactEditorSheet
        open={newContactOpen}
        onClose={() => setNewContactOpen(false)}
        onSaved={(id) => {
          const found = contacts.find((c) => c.id === id)
          if (mode === 'lump') {
            if (found) onLumpNameChange(found.name)
          } else if (found) {
            addItem(found)
          }
        }}
      />
    </View>
  )
}

export function buildDisbursementDrafts(
  mode: 'lump' | 'itemized',
  lumpAmount: string,
  lumpName: string,
  items: DisbursementEditorItem[],
  scale: number,
  randomBytes: (len: number) => Uint8Array,
): DisbursementItemDraft[] {
  if (mode === 'lump') {
    const amt = parseAmount(lumpAmount.trim().replace(/,/g, ''), scale)
    if (!amt || amt <= 0n) return []
    return [
      {
        id: uuidv7(randomBytes(10)),
        contactId: null,
        recipientName: lumpName.trim() || 'Disbursement',
        plannedAmount: amt,
        dueAt: null,
        note: null,
      },
    ]
  }
  const out: DisbursementItemDraft[] = []
  for (const it of items) {
    const amt = parseAmount(it.amountStr.trim().replace(/,/g, ''), scale)
    if (!amt || amt <= 0n || !it.recipientName.trim()) continue
    out.push({
      id: it.id,
      contactId: it.contactId,
      recipientName: it.recipientName.trim(),
      plannedAmount: amt,
      dueAt: it.dueAt ? it.dueAt.toISOString() : null,
      note: null,
    })
  }
  return out
}

/**
 * Ensures every named disbursement recipient is linked to a Contact, creating new
 * manual Contacts for any unrecognized recipient names.
 */
export async function resolveDisbursementContacts(
  drafts: DisbursementItemDraft[],
  contacts: readonly Contact[],
  ledger: LedgerRepository,
  randomBytes: (len: number) => Uint8Array,
): Promise<{ drafts: DisbursementItemDraft[]; createdAny: boolean }> {
  const byLowerName = new Map<string, string>()
  for (const c of contacts) {
    if (!c.deleted) byLowerName.set(c.name.trim().toLowerCase(), c.id)
  }

  let createdAny = false
  const resolved: DisbursementItemDraft[] = []

  for (const d of drafts) {
    const trimmed = d.recipientName.trim()
    if (d.contactId || !trimmed || trimmed === 'Disbursement') {
      resolved.push(d)
      continue
    }
    const key = trimmed.toLowerCase()
    let contactId = byLowerName.get(key) ?? null
    if (!contactId) {
      contactId = uuidv7(randomBytes(10))
      await ledger.saveContact({
        id: contactId,
        name: trimmed,
        phone: null,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      })
      byLowerName.set(key, contactId)
      createdAny = true
    }
    resolved.push({ ...d, contactId })
  }

  return { drafts: resolved, createdAny }
}

/** Bottom sheet to record a partial or full receipt on a Receivable (with pro-rata income/hold split). */
export function RecordReceiptSheet({
  open,
  receivable,
  accounts,
  onClose,
}: {
  open: boolean
  receivable: ReceivableView
  accounts: Account[]
  onClose: () => void
}) {
  const haptics = useHaptics()
  const { randomBytes } = useServices()
  const { record, isPending, error, reset } = useRecordReceipt()
  const matchingAccounts = useMemo(
    () => accounts.filter((a) => !a.archived && a.asset === receivable.asset),
    [accounts, receivable.asset],
  )
  const [accountId, setAccountId] = useState(matchingAccounts[0]?.id ?? '')
  const [amountStr, setAmountStr] = useState('')
  const [holdStr, setHoldStr] = useState('')
  const [customSplit, setCustomSplit] = useState(false)
  const [occurredAt, setOccurredAt] = useState(() => new Date())
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!open) return
    reset()
    setAccountId(matchingAccounts[0]?.id ?? '')
    const defAmt =
      receivable.remainingToReceive > 0n ? receivable.remainingToReceive : receivable.expectedAmount
    const str = formatPlainAmount(defAmt, receivable.scale)
    setAmountStr(str)
    setCustomSplit(false)
    const split = proRataReceiptSplit({
      receiptAmount: defAmt,
      expectedAmount: receivable.expectedAmount,
      plannedDisbursement: receivable.plannedDisbursement,
      alreadyReceived: receivable.receivedGross,
      alreadyHeld: receivable.heldTotal,
    })
    setHoldStr(formatPlainAmount(split.holdPart, receivable.scale))
    setOccurredAt(new Date())
    setNote('')
  }, [open, receivable.id])

  const parsedTotal = parseAmount(amountStr.trim().replace(/,/g, ''), receivable.scale) ?? 0n

  useEffect(() => {
    if (customSplit) return
    const split = proRataReceiptSplit({
      receiptAmount: parsedTotal,
      expectedAmount: receivable.expectedAmount,
      plannedDisbursement: receivable.plannedDisbursement,
      alreadyReceived: receivable.receivedGross,
      alreadyHeld: receivable.heldTotal,
    })
    setHoldStr(formatPlainAmount(split.holdPart, receivable.scale))
  }, [parsedTotal, customSplit])

  const parsedHold =
    receivable.plannedDisbursement > 0n
      ? (parseAmount(holdStr.trim().replace(/,/g, ''), receivable.scale) ?? 0n)
      : 0n
  const clampedHold = parsedHold > parsedTotal ? parsedTotal : parsedHold
  const incomePart = parsedTotal > clampedHold ? parsedTotal - clampedHold : 0n

  function quickFill(ratioNum: bigint, ratioDen: bigint) {
    haptics.tap()
    const base =
      receivable.remainingToReceive > 0n ? receivable.remainingToReceive : receivable.expectedAmount
    const amt = (base * ratioNum) / ratioDen
    setAmountStr(formatPlainAmount(amt, receivable.scale))
  }

  async function submit() {
    if (!accountId || parsedTotal <= 0n) return
    await record({
      receivableId: receivable.id,
      groupId: uuidv7(randomBytes(10)),
      incomeTxId: uuidv7(randomBytes(10)),
      holdTxId: uuidv7(randomBytes(10)),
      accountId,
      incomeAmount: incomePart,
      holdAmount: clampedHold,
      occurredAt: occurredAt.toISOString(),
      note: note.trim() || null,
      rateToBase: null,
      updatedAt: new Date().toISOString(),
    })
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={onClose} label="Record receipt">
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          Record receipt
        </Text>

        <View className="flex-row gap-2">
          <Chip label="25%" onPress={() => quickFill(1n, 4n)} />
          <Chip label="50%" onPress={() => quickFill(1n, 2n)} />
          <Chip label="Full remaining" onPress={() => quickFill(1n, 1n)} />
        </View>

        <Field label={`Received amount (${receivable.asset})`}>
          <Input
            value={amountStr}
            onChangeText={setAmountStr}
            placeholder="0"
            keyboardType="decimal-pad"
          />
        </Field>

        {receivable.plannedDisbursement > 0n && parsedTotal > 0n ? (
          <View className="bg-secondary/70 border-border gap-2 rounded-lg border p-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-medium">Allocation (Pro-rata)</Text>
              <Pressable onPress={() => setCustomSplit(!customSplit)}>
                <Text className="text-link text-xs font-semibold">
                  {customSplit ? 'Auto pro-rata' : 'Edit split'}
                </Text>
              </Pressable>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-muted-foreground text-xs">Your net income</Text>
              <Text className="text-income text-sm font-semibold tabular-nums">
                {formatMoney(incomePart, receivable.asset, receivable.scale)}
              </Text>
            </View>
            {customSplit ? (
              <Field label={`For disbursement (${receivable.asset})`}>
                <Input
                  value={holdStr}
                  onChangeText={setHoldStr}
                  placeholder="0"
                  keyboardType="decimal-pad"
                />
              </Field>
            ) : (
              <View className="flex-row items-center justify-between">
                <Text className="text-muted-foreground text-xs">Held to disburse</Text>
                <Text className="text-foreground text-sm font-semibold tabular-nums">
                  {formatMoney(clampedHold, receivable.asset, receivable.scale)}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        <Field label="Deposit to account">
          <AccountChips accounts={matchingAccounts} selectedId={accountId} onPick={setAccountId} />
        </Field>

        <DateTimeField
          label="Date"
          mode="datetime"
          value={occurredAt}
          displayValue={occurredAt.toLocaleDateString()}
          onChange={setOccurredAt}
          maximumDate={new Date()}
        />

        <Field label="Note (optional)">
          <Input
            value={note}
            onChangeText={setNote}
            placeholder={receivable.title}
            maxLength={500}
          />
        </Field>

        <FormError message={error} />

        <View className="flex-row gap-3">
          <Button variant="secondary" className="flex-1" onPress={onClose}>
            <Text>Cancel</Text>
          </Button>
          <Button
            className="flex-1"
            onPress={() => void submit()}
            loading={isPending}
            disabled={!accountId || parsedTotal <= 0n}
          >
            <Text>Save receipt</Text>
          </Button>
        </View>
      </View>
    </BottomSheet>
  )
}

/** Bottom sheet to pay out (or pre-disburse) funds on a Receivable. */
export function RecordDisbursementSheet({
  open,
  receivable,
  preselectedItemId,
  accounts,
  onClose,
}: {
  open: boolean
  receivable: ReceivableView
  preselectedItemId: string | null
  accounts: Account[]
  onClose: () => void
}) {
  const haptics = useHaptics()
  const { randomBytes } = useServices()
  const { record, isPending, error, reset } = useRecordDisbursement()
  const matchingAccounts = useMemo(
    () => accounts.filter((a) => !a.archived && a.asset === receivable.asset),
    [accounts, receivable.asset],
  )
  const unpaidItems = useMemo(
    () => receivable.itemViews.filter((i) => !i.paid),
    [receivable.itemViews],
  )
  const [accountId, setAccountId] = useState(matchingAccounts[0]?.id ?? '')
  const [itemId, setItemId] = useState<string | null>(preselectedItemId)
  const [amountStr, setAmountStr] = useState('')
  const [feeStr, setFeeStr] = useState('')
  const [occurredAt, setOccurredAt] = useState(() => new Date())
  const [note, setNote] = useState('')

  const selectedAccount = matchingAccounts.find((a) => a.id === accountId)
  const canFee = Boolean(selectedAccount && selectedAccount.type !== 'cash')

  useEffect(() => {
    if (!open) return
    reset()
    setAccountId(matchingAccounts[0]?.id ?? '')
    const initialItemId =
      preselectedItemId && unpaidItems.some((i) => i.id === preselectedItemId)
        ? preselectedItemId
        : (unpaidItems[0]?.id ?? null)
    setItemId(initialItemId)
    const item = initialItemId ? unpaidItems.find((i) => i.id === initialItemId) : undefined
    const defAmt = item
      ? item.remainingAmount
      : receivable.remainingToDisburse > 0n
        ? receivable.remainingToDisburse
        : receivable.netDisbursementBalance > 0n
          ? receivable.netDisbursementBalance
          : 0n
    setAmountStr(defAmt > 0n ? formatPlainAmount(defAmt, receivable.scale) : '')
    setFeeStr('')
    setOccurredAt(new Date())
    setNote('')
  }, [open, receivable.id, preselectedItemId])

  const parsedAmount = parseAmount(amountStr.trim().replace(/,/g, ''), receivable.scale) ?? 0n
  const parsedFee = canFee ? (parseOptionalFee(feeStr, receivable.scale) ?? 0n) : 0n
  const selectedItem = unpaidItems.find((i) => i.id === itemId)
  const maxAmount = selectedItem
    ? selectedItem.remainingAmount
    : receivable.remainingToDisburse > receivable.netDisbursementBalance
      ? receivable.remainingToDisburse
      : receivable.netDisbursementBalance > 0n
        ? receivable.netDisbursementBalance
        : 0n
  const exceedsMax = parsedAmount > maxAmount
  const isPreDisburse =
    receivable.remainingToReceive > 0n &&
    (receivable.receivedGross === 0n || receivable.heldTotal <= receivable.disbursedTotal)

  async function submit() {
    if (!accountId || parsedAmount <= 0n || exceedsMax || maxAmount <= 0n) return
    await record({
      id: uuidv7(randomBytes(10)),
      receivableId: receivable.id,
      disbursementItemId: itemId,
      accountId,
      amount: parsedAmount,
      fee: parsedFee,
      feeId: uuidv7(randomBytes(10)),
      occurredAt: occurredAt.toISOString(),
      note: note.trim() || null,
      rateToBase: null,
      updatedAt: new Date().toISOString(),
    })
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={onClose} label="Record disbursement">
      <View className="gap-4">
        <View className="gap-1">
          <Text role="heading" className="text-xl font-semibold tracking-tight">
            {isPreDisburse ? 'Pre-disburse funds' : 'Disburse funds'}
          </Text>
          {isPreDisburse ? (
            <Text className="text-muted-foreground text-xs">
              Paid out of pocket before receipt — tracked as an advance and netted automatically
              when income arrives.
            </Text>
          ) : null}
        </View>

        {unpaidItems.length > 0 ? (
          <Field label="Recipient">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              {unpaidItems.map((it) => (
                <Chip
                  key={it.id}
                  label={`${it.recipientName} · ${it.remainingLabel}`}
                  selected={itemId === it.id}
                  onPress={() => {
                    haptics.tap()
                    setItemId(it.id)
                    setAmountStr(formatPlainAmount(it.remainingAmount, receivable.scale))
                  }}
                />
              ))}
              {receivable.itemViews.length === 0 ? (
                <Chip
                  label="General"
                  selected={itemId === null}
                  onPress={() => {
                    haptics.tap()
                    setItemId(null)
                  }}
                />
              ) : null}
            </ScrollView>
          </Field>
        ) : null}

        <Field
          label={`Amount (${receivable.asset})`}
          error={
            exceedsMax
              ? `Max remaining is ${formatMoney(maxAmount, receivable.asset, receivable.scale)}. Edit the receivable plan to increase it.`
              : undefined
          }
        >
          <Input
            value={amountStr}
            onChangeText={setAmountStr}
            placeholder="0"
            keyboardType="decimal-pad"
          />
        </Field>

        <Field label="Pay from account">
          <AccountChips accounts={matchingAccounts} selectedId={accountId} onPick={setAccountId} />
        </Field>

        {canFee ? (
          <Field label={`Transaction fee (${receivable.asset}, optional)`}>
            <Input
              value={feeStr}
              onChangeText={setFeeStr}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </Field>
        ) : null}

        <DateTimeField
          label="Date"
          mode="datetime"
          value={occurredAt}
          displayValue={occurredAt.toLocaleDateString()}
          onChange={setOccurredAt}
          maximumDate={new Date()}
        />

        <Field label="Note (optional)">
          <Input
            value={note}
            onChangeText={setNote}
            placeholder="e.g. Sent via bKash"
            maxLength={500}
          />
        </Field>

        <FormError message={error} />

        <View className="flex-row gap-3">
          <Button variant="secondary" className="flex-1" onPress={onClose}>
            <Text>Cancel</Text>
          </Button>
          <Button
            className="flex-1"
            onPress={() => void submit()}
            loading={isPending}
            disabled={!accountId || parsedAmount <= 0n || exceedsMax || maxAmount <= 0n}
          >
            <Text>Record payout</Text>
          </Button>
        </View>
      </View>
    </BottomSheet>
  )
}

function formatPlainAmount(minor: bigint, scale: number): string {
  if (minor <= 0n) return '0'
  const div = 10n ** BigInt(scale)
  const whole = minor / div
  const frac = minor % div
  if (frac === 0n) return whole.toString()
  return `${whole}.${frac.toString().padStart(scale, '0').replace(/0+$/, '')}`
}
