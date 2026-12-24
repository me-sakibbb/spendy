import {
  computeEqualSplit,
  dayKey,
  DEFAULT_SPLIT_REMINDER_DAYS,
  defaultSplitDueDate,
  formatDayHeading,
  formatMoney,
  parseAmount,
  validateCustomSplit,
  type SplitMode,
} from '@spendy/core'
import { Chip, cn, Icon, Input, PressableScale, SegmentedControl, Switch, Text } from '@spendy/ui'
import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import type { Contact } from '../../data/ledger'
import { ContactPickerSheet } from '../contacts/components'

export type SplitBillState = {
  enabled: boolean
  mode: SplitMode
  selectedContactIds: string[]
  myShareStr: string
  customAmounts: Record<string, string>
  dueAt: Date
}

export function createInitialSplitState(occurredAt: Date): SplitBillState {
  return {
    enabled: false,
    mode: 'equal',
    selectedContactIds: [],
    myShareStr: '',
    customAmounts: {},
    dueAt: defaultSplitDueDate(occurredAt, DEFAULT_SPLIT_REMINDER_DAYS),
  }
}

export function resolveSplitShares(
  state: SplitBillState,
  totalMinor: bigint,
  scale: number,
): {
  valid: boolean
  myShare: bigint
  participants: { contactId: string; amount: bigint }[]
  friendsTotal: bigint
  diff: bigint
} {
  if (state.selectedContactIds.length === 0 || totalMinor <= 0n) {
    return {
      valid: false,
      myShare: totalMinor,
      participants: [],
      friendsTotal: 0n,
      diff: 0n,
    }
  }

  if (state.mode === 'equal') {
    const count = state.selectedContactIds.length + 1
    const eq = computeEqualSplit(totalMinor, count)
    const participants = state.selectedContactIds.map((contactId) => ({
      contactId,
      amount: eq.perFriend,
    }))
    const friendsTotal = eq.perFriend * BigInt(participants.length)
    return {
      valid: eq.perFriend > 0n && eq.myShare + friendsTotal === totalMinor,
      myShare: eq.myShare,
      participants,
      friendsTotal,
      diff: 0n,
    }
  }

  const myShare = parseAmount(state.myShareStr.trim().replace(/,/g, ''), scale) ?? 0n
  const participants = state.selectedContactIds.map((contactId) => ({
    contactId,
    amount:
      parseAmount((state.customAmounts[contactId] ?? '').trim().replace(/,/g, ''), scale) ?? 0n,
  }))
  const check = validateCustomSplit(
    totalMinor,
    myShare,
    participants.map((p) => p.amount),
  )
  const friendsTotal = participants.reduce((acc, p) => acc + p.amount, 0n)
  return {
    valid: check.valid,
    myShare,
    participants,
    friendsTotal,
    diff: check.diff,
  }
}

/**
 * Toggle card embedded in Quick Add Expense (F55):
 * Equal / Custom split, Contact chips + inline "+ Add person", and automatic +7d payback reminder.
 */
export function SplitBillSection({
  state,
  onChange,
  totalMinor,
  asset,
  scale,
  contacts,
  occurredAt,
}: {
  state: SplitBillState
  onChange: (next: SplitBillState) => void
  totalMinor: bigint
  asset: string
  scale: number
  contacts: Contact[]
  occurredAt: Date
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const liveContacts = useMemo(() => contacts.filter((c) => !c.deleted), [contacts])
  const contactById = useMemo(() => new Map(liveContacts.map((c) => [c.id, c])), [liveContacts])

  const resolved = useMemo(
    () => resolveSplitShares(state, totalMinor, scale),
    [state, totalMinor, scale],
  )

  function toggleContact(id: string) {
    const exists = state.selectedContactIds.includes(id)
    const nextIds = exists
      ? state.selectedContactIds.filter((c) => c !== id)
      : [...state.selectedContactIds, id]
    onChange({ ...state, selectedContactIds: nextIds })
  }

  return (
    <View className="gap-3">
      <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
        <View className="flex-1 flex-row items-center gap-2.5">
          <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
            <Icon name="users" size={17} className="text-link" />
          </View>
          <View className="flex-1 gap-0.5">
            <Text className="text-sm font-semibold">Split this bill</Text>
            <Text className="text-muted-foreground text-xs">
              Only your share counts as expense; sets payback reminders
            </Text>
          </View>
        </View>
        <Switch
          checked={state.enabled}
          onCheckedChange={(enabled) => onChange({ ...state, enabled })}
          aria-label="Split this bill"
        />
      </View>

      {state.enabled ? (
        <View className="gap-3">
          <SegmentedControl<SplitMode>
            label="Split mode"
            options={[
              { value: 'equal', label: 'Equal' },
              { value: 'custom', label: 'Custom' },
            ]}
            value={state.mode}
            onChange={(mode) => onChange({ ...state, mode })}
          />

          <View className="gap-1.5">
            <Text className="text-muted-foreground text-xs font-medium">Who’s splitting?</Text>
            <PressableScale
              onPress={() => setPickerOpen(true)}
              className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
            >
              <View className="bg-card h-9 w-9 items-center justify-center rounded-full">
                <Icon name="users" size={16} className="text-muted-foreground" />
              </View>
              <Text
                className={
                  state.selectedContactIds.length > 0
                    ? 'flex-1 font-medium'
                    : 'text-muted-foreground flex-1'
                }
                numberOfLines={1}
              >
                {state.selectedContactIds.length > 0
                  ? `${state.selectedContactIds.length} selected · Edit people`
                  : 'Pick people to split with'}
              </Text>
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </PressableScale>
          </View>

          {state.selectedContactIds.length > 0 ? (
            <View className="gap-1">
              <View className="border-border flex-row items-center justify-between gap-3 border-b py-2">
                <Text className="min-w-0 flex-1 text-sm font-medium">You (your expense)</Text>
                {state.mode === 'equal' ? (
                  <Text className="text-expense text-sm font-semibold tabular-nums">
                    {formatMoney(resolved.myShare, asset, scale)}
                  </Text>
                ) : (
                  <View className="w-28">
                    <Input
                      value={state.myShareStr}
                      onChangeText={(v) => onChange({ ...state, myShareStr: v })}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  </View>
                )}
              </View>

              {state.selectedContactIds.map((cid, idx) => {
                const name = contactById.get(cid)?.name ?? 'Friend'
                const share = resolved.participants.find((p) => p.contactId === cid)?.amount ?? 0n
                const isLast = idx === state.selectedContactIds.length - 1
                return (
                  <View
                    key={cid}
                    className={cn(
                      'flex-row items-center justify-between gap-3 py-2',
                      !isLast && 'border-border border-b',
                    )}
                  >
                    <Text
                      className="text-muted-foreground min-w-0 flex-1 text-sm"
                      numberOfLines={1}
                    >
                      {name}
                    </Text>
                    {state.mode === 'equal' ? (
                      <Text className="text-link text-sm font-semibold tabular-nums">
                        {formatMoney(share, asset, scale)}
                      </Text>
                    ) : (
                      <View className="w-28">
                        <Input
                          value={state.customAmounts[cid] ?? ''}
                          onChangeText={(v) =>
                            onChange({
                              ...state,
                              customAmounts: { ...state.customAmounts, [cid]: v },
                            })
                          }
                          placeholder="0"
                          keyboardType="decimal-pad"
                        />
                      </View>
                    )}
                  </View>
                )
              })}

              {state.mode === 'custom' && totalMinor > 0n && resolved.diff !== 0n ? (
                <Text className="text-destructive pt-1 text-xs font-medium tabular-nums">
                  {resolved.diff > 0n
                    ? `${formatMoney(resolved.diff, asset, scale)} left to assign`
                    : `${formatMoney(-resolved.diff, asset, scale)} over total bill`}
                </Text>
              ) : null}
            </View>
          ) : null}

          <View className="gap-1.5">
            <Text className="text-muted-foreground text-xs font-medium">Payback reminder</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2"
            >
              {[3, 7, 14].map((days) => {
                const candidate = defaultSplitDueDate(occurredAt, days)
                const selected = dayKey(state.dueAt) === dayKey(candidate)
                return (
                  <Chip
                    key={days}
                    label={`In ${days} days`}
                    selected={selected}
                    onPress={() => onChange({ ...state, dueAt: candidate })}
                  />
                )
              })}
            </ScrollView>
            <DateTimeField
              label="Due date"
              mode="date"
              value={state.dueAt}
              displayValue={formatDayHeading(dayKey(state.dueAt))}
              onChange={(d) => onChange({ ...state, dueAt: d })}
            />
          </View>

          {totalMinor > 0n && state.selectedContactIds.length > 0 ? (
            <View className="bg-secondary/80 flex-row items-center justify-between rounded-lg px-3 py-2">
              <Text className="text-muted-foreground text-xs">
                Your expense:{' '}
                <Text
                  className={cn(
                    'font-semibold tabular-nums',
                    resolved.myShare > 0n ? 'text-expense' : 'text-foreground',
                  )}
                >
                  {formatMoney(resolved.myShare, asset, scale)}
                </Text>
              </Text>
              <Text className="text-muted-foreground text-xs">
                {state.selectedContactIds.length}{' '}
                {state.selectedContactIds.length === 1 ? 'person owes' : 'people owe'}{' '}
                <Text className="text-link font-semibold tabular-nums">
                  {formatMoney(resolved.friendsTotal, asset, scale)}
                </Text>
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <ContactPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        contacts={liveContacts}
        mode="multiple"
        title="Who’s splitting?"
        selectedIds={state.selectedContactIds}
        onToggle={(c) => toggleContact(c.id)}
      />
    </View>
  )
}
