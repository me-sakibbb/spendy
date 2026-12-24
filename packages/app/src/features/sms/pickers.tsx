import { normalizePackageName, normalizeSmsSender } from '@spendy/core'
import { AccountMark, BottomSheet, cn, Icon, PressableScale, SearchInput, Text } from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { useHaptics, type InstalledApp } from '../../provider/services'

const MAX_APP_ROWS = 60

/** Searchable vertical BottomSheet drawer for picking an installed Android app (F51). */
export function InstalledAppPickerSheet({
  open,
  onClose,
  apps,
  selectedPackageName,
  onPick,
}: {
  open: boolean
  onClose: () => void
  apps: InstalledApp[]
  selectedPackageName: string
  onPick: (app: InstalledApp) => void
}) {
  const haptics = useHaptics()
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const selectedNorm = normalizePackageName(selectedPackageName)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return apps
    return apps.filter(
      (a) => a.appName.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q),
    )
  }, [apps, query])

  const visible = filtered.slice(0, MAX_APP_ROWS)

  return (
    <BottomSheet open={open} onClose={onClose} label="Choose installed app">
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          Choose app
        </Text>

        <SearchInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search installed apps (e.g. RedotPay)"
        />

        {visible.length === 0 ? (
          <Text className="text-muted-foreground py-6 text-center text-sm">
            No matching apps found.
          </Text>
        ) : (
          <ScrollView
            className="max-h-96"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2 pb-1"
          >
            {visible.map((app) => {
              const active = normalizePackageName(app.packageName) === selectedNorm
              return (
                <PressableScale
                  key={app.packageName}
                  onPress={() => {
                    haptics.tap()
                    onPick(app)
                    onClose()
                  }}
                  className={cn(
                    'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                    active && 'border-primary border',
                  )}
                >
                  <AccountMark icon="bell" />
                  <View className="min-w-0 flex-1">
                    <Text className="font-medium" numberOfLines={1}>
                      {app.appName}
                    </Text>
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {app.packageName}
                    </Text>
                  </View>
                  {active ? <Icon name="check" size={18} className="text-link" /> : null}
                </PressableScale>
              )
            })}
            {filtered.length > MAX_APP_ROWS ? (
              <Text className="text-muted-foreground pt-1 text-center text-xs">
                Showing {MAX_APP_ROWS} of {filtered.length} apps — search to narrow down
              </Text>
            ) : null}
          </ScrollView>
        )}
      </View>
    </BottomSheet>
  )
}

/** Searchable vertical BottomSheet drawer for picking a suggested or recent SMS sender (F51). */
export function SmsSenderPickerSheet({
  open,
  onClose,
  senders,
  selectedSender,
  onPick,
}: {
  open: boolean
  onClose: () => void
  senders: string[]
  selectedSender: string
  onPick: (senderAddress: string) => void
}) {
  const haptics = useHaptics()
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const selectedNorm = normalizeSmsSender(selectedSender)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return senders
    return senders.filter((s) => s.toLowerCase().includes(q))
  }, [senders, query])

  return (
    <BottomSheet open={open} onClose={onClose} label="Choose SMS sender">
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          Choose SMS sender
        </Text>

        <SearchInput value={query} onChangeText={setQuery} placeholder="Search SMS senders" />

        {filtered.length === 0 ? (
          <Text className="text-muted-foreground py-6 text-center text-sm">
            No matching SMS senders found.
          </Text>
        ) : (
          <ScrollView
            className="max-h-80"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2 pb-1"
          >
            {filtered.map((addr) => {
              const active = normalizeSmsSender(addr) === selectedNorm
              return (
                <PressableScale
                  key={addr}
                  onPress={() => {
                    haptics.tap()
                    onPick(addr)
                    onClose()
                  }}
                  className={cn(
                    'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                    active && 'border-primary border',
                  )}
                >
                  <AccountMark icon="message-square" />
                  <Text className="min-w-0 flex-1 font-medium" numberOfLines={1}>
                    {addr}
                  </Text>
                  {active ? <Icon name="check" size={18} className="text-link" /> : null}
                </PressableScale>
              )
            })}
          </ScrollView>
        )}
      </View>
    </BottomSheet>
  )
}
