import {
  notificationAppFormSchema,
  SMS_PARSE_MODES,
  smsSenderFormSchema,
  suggestNotificationAppForAccount,
  suggestSmsSenderForAccount,
  type SmsParseMode,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Choice,
  Field,
  Icon,
  ListRow,
  PressableScale,
  Screen,
  ScreenHeader,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Controller } from 'react-hook-form'
import { AppState, type AppStateStatus, Platform, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { NotificationApp, SmsSender } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useServices, type DeviceAppNotification, type InstalledApp } from '../../provider/services'
import { useAccounts, type Account } from '../accounts/hooks'
import { PhoneContactPickerSheet } from '../contacts/components'
import { useProfile, useUpdateProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'
import { AccountChips } from '../transactions/components'
import {
  useDeleteNotificationApp,
  useDeleteSmsSender,
  useNotificationApps,
  useSmsScanner,
  useSmsSenders,
  useToggleNotificationApp,
  useToggleSmsSender,
  useUpsertNotificationApp,
  useUpsertSmsSender,
} from './hooks'
import { InstalledAppPickerSheet, SmsSenderPickerSheet } from './pickers'

const SMS_MODE_COPY: Record<SmsParseMode, { title: string; description: string }> = {
  ai: {
    title: 'Smart AI',
    description: 'Uses cloud AI to extract amount, fee, title & category accurately',
  },
  on_device: {
    title: 'Private (on-device)',
    description: 'Matches common bank & bKash formats locally — SMS never leaves your phone',
  },
  off: {
    title: 'Off',
    description: "Don't read SMS — log transactions manually",
  },
}

/** Auto-read transactions configuration: SMS senders & watched Android apps (F51). Route /settings/sms. */
export function SmsSettingsScreen() {
  const router = useAppRouter()
  const { smsReader, notificationReader, readPhoneContacts } = useServices()
  const profile = useProfile().data
  const updateProfile = useUpdateProfile()
  const sendersQuery = useSmsSenders()
  const appsQuery = useNotificationApps()
  const accountsQuery = useAccounts()
  const upsertSender = useUpsertSmsSender()
  const toggleSender = useToggleSmsSender()
  const deleteSender = useDeleteSmsSender()
  const upsertApp = useUpsertNotificationApp()
  const toggleApp = useToggleNotificationApp()
  const deleteApp = useDeleteNotificationApp()
  const scanner = useSmsScanner()
  const toast = useToast()

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const isAndroid = Platform.OS === 'android' || Boolean(smsReader) || Boolean(notificationReader)

  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [hasNotifPermission, setHasNotifPermission] = useState<boolean | null>(null)
  const [isListenerConnected, setIsListenerConnected] = useState<boolean | null>(null)
  const [recentSenders, setRecentSenders] = useState<string[]>([])
  const [installedApps, setInstalledApps] = useState<InstalledApp[]>([])
  const [bufferedNotifs, setBufferedNotifs] = useState<DeviceAppNotification[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [senderPickerOpen, setSenderPickerOpen] = useState(false)
  const [contactPickerOpen, setContactPickerOpen] = useState(false)
  const [editing, setEditing] = useState<SmsSender | undefined>(undefined)
  const [appSheetOpen, setAppSheetOpen] = useState(false)
  const [appPickerOpen, setAppPickerOpen] = useState(false)
  const [editingApp, setEditingApp] = useState<NotificationApp | undefined>(undefined)

  const liveAccounts = useMemo(
    () =>
      (accountsQuery.data ?? []).filter(
        (a) => !a.archived && (a.asset === 'BDT' || a.asset === 'USD'),
      ),
    [accountsQuery.data],
  )
  const nonCashAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && a.type !== 'cash'),
    [accountsQuery.data],
  )
  const accountById = useMemo(
    () => new Map<string, Account>((accountsQuery.data ?? []).map((a) => [a.id, a])),
    [accountsQuery.data],
  )

  useEffect(() => {
    if (!smsReader?.isAvailable) return
    void smsReader.hasPermission().then((granted) => {
      setHasPermission(granted)
      if (granted) {
        void smsReader
          .listRecentSenders(20)
          .then(setRecentSenders)
          .catch(() => {})
      }
    })
  }, [smsReader])

  useEffect(() => {
    if (!notificationReader?.isAvailable) return
    const refreshNotif = () => {
      void notificationReader
        .hasPermission()
        .then(setHasNotifPermission)
        .catch(() => {})
      if (notificationReader.isListenerConnected) {
        void notificationReader
          .isListenerConnected()
          .then(setIsListenerConnected)
          .catch(() => {})
      }
      void notificationReader
        .readQueuedNotifications(0, 20)
        .then((items) => setBufferedNotifs([...items].reverse()))
        .catch(() => {})
    }
    refreshNotif()
    void notificationReader
      .listInstalledApps()
      .then(setInstalledApps)
      .catch(() => {})
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') refreshNotif()
    })
    return () => sub.remove()
  }, [notificationReader, scanner.lastSummary?.scannedAt])

  const reconnectNotificationListener = async () => {
    if (!notificationReader?.requestRebind) return
    await notificationReader.requestRebind().catch(() => false)
    if (notificationReader.isListenerConnected) {
      const connected = await notificationReader.isListenerConnected().catch(() => null)
      setIsListenerConnected(connected)
      toast.show({
        message: connected
          ? 'Notification listener connected.'
          : 'Rebind requested — toggle Spendy off & on in Notification access if it stays paused.',
      })
    }
  }

  const requestSmsPermission = async () => {
    if (!smsReader) return
    const granted = await smsReader.requestPermission()
    setHasPermission(granted)
    if (granted) {
      void smsReader
        .listRecentSenders(20)
        .then(setRecentSenders)
        .catch(() => {})
      void scanner.scanNow()
    } else {
      toast.show({ message: 'SMS permission is needed to read transactional messages.' })
    }
  }

  const form = useZodForm(smsSenderFormSchema, {
    senderAddress: '',
    accountId: liveAccounts[0]?.id ?? '',
    label: '',
  })

  const watchedAccountId = form.watch('accountId')
  const selectedAccount = accountById.get(watchedAccountId)
  const accountSuggestion = useMemo(() => {
    if (!selectedAccount) {
      return { defaultSender: null, suggestions: recentSenders, askFromList: true }
    }
    return suggestSmsSenderForAccount({
      accountName: selectedAccount.name,
      accountType: selectedAccount.type,
      recentSenders,
    })
  }, [selectedAccount, recentSenders])

  const openAddSheet = () => {
    setEditing(undefined)
    setSenderPickerOpen(false)
    setContactPickerOpen(false)
    const firstAccount = liveAccounts[0]
    const initialSuggestion = firstAccount
      ? suggestSmsSenderForAccount({
          accountName: firstAccount.name,
          accountType: firstAccount.type,
          recentSenders,
        })
      : null
    form.reset({
      senderAddress: initialSuggestion?.defaultSender ?? '',
      accountId: firstAccount?.id ?? '',
      label: '',
    })
    setSheetOpen(true)
  }

  const openEditSheet = (sender: SmsSender) => {
    setEditing(sender)
    setSenderPickerOpen(false)
    setContactPickerOpen(false)
    form.reset({
      senderAddress: sender.senderAddress,
      accountId: sender.accountId,
      label: sender.label ?? '',
    })
    setSheetOpen(true)
  }

  const handleSaveSender = form.handleSubmit(async (values) => {
    await upsertSender.mutateAsync({
      existing: editing,
      senderAddress: values.senderAddress,
      accountId: values.accountId,
      label: values.label || null,
    })
    setSheetOpen(false)
  })

  const appForm = useZodForm(notificationAppFormSchema, {
    packageName: '',
    appName: '',
    accountId: nonCashAccounts[0]?.id ?? '',
    label: '',
  })

  const watchedAppAccountId = appForm.watch('accountId')
  const selectedAppAccount = accountById.get(watchedAppAccountId)
  const appSuggestion = useMemo(
    () =>
      suggestNotificationAppForAccount({
        accountName: selectedAppAccount?.name ?? '',
        installedApps,
      }),
    [selectedAppAccount?.name, installedApps],
  )

  const openAddAppSheet = () => {
    setEditingApp(undefined)
    setAppPickerOpen(false)
    const firstAcct = nonCashAccounts[0]
    const initial = suggestNotificationAppForAccount({
      accountName: firstAcct?.name ?? '',
      installedApps,
    })
    appForm.reset({
      packageName: initial.defaultApp?.packageName ?? '',
      appName: initial.defaultApp?.appName ?? '',
      accountId: firstAcct?.id ?? '',
      label: '',
    })
    setAppSheetOpen(true)
  }

  const openEditAppSheet = (app: NotificationApp) => {
    setEditingApp(app)
    setAppPickerOpen(false)
    appForm.reset({
      packageName: app.packageName,
      appName: app.appName,
      accountId: app.accountId,
      label: app.label ?? '',
    })
    setAppSheetOpen(true)
  }

  const handleSaveApp = appForm.handleSubmit(async (values) => {
    await upsertApp.mutateAsync({
      existing: editingApp,
      packageName: values.packageName,
      appName: values.appName,
      accountId: values.accountId,
      label: values.label || null,
    })
    setAppSheetOpen(false)
  })

  if (!isAndroid) {
    return (
      <Screen className="gap-6">
        <ScreenHeader title="Auto-read transactions" onBack={() => router.back(ROUTES.settings)} />
        <View className="bg-card border-border gap-2 rounded-lg border p-4">
          <Text className="font-medium">Android only</Text>
          <Text className="text-muted-foreground text-sm">
            Reading bank SMS and app notifications is available on the Spendy Android app.
          </Text>
        </View>
      </Screen>
    )
  }

  const senders = sendersQuery.data ?? []
  const apps = appsQuery.data ?? []

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Auto-read transactions" onBack={() => router.back(ROUTES.settings)} />

      {!smsReader?.isAvailable && !notificationReader?.isAvailable ? (
        <View className="bg-secondary/70 border-border gap-1.5 rounded-lg border p-4">
          <Text className="font-medium">App update required</Text>
          <Text className="text-muted-foreground text-sm">
            This Android build doesn&apos;t include the native SMS or notification reader yet.
            Install the latest APK build to scan automatically.
          </Text>
        </View>
      ) : null}

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Reading mode
        </Text>
        <View role="radiogroup" className="gap-2.5">
          {SMS_PARSE_MODES.map((mode) => (
            <Choice
              key={mode}
              selected={smsMode === mode}
              onPress={() =>
                updateProfile.mutate(
                  mode === 'ai'
                    ? { sms_parse_mode: 'ai', cloud_ai_enabled: true }
                    : { sms_parse_mode: mode },
                )
              }
              {...SMS_MODE_COPY[mode]}
            />
          ))}
        </View>
      </View>

      {smsMode !== 'off' && smsReader?.isAvailable && hasPermission === false ? (
        <View className="bg-card border-border gap-3 rounded-lg border p-4">
          <View className="gap-1">
            <Text className="font-medium">Allow SMS permission</Text>
            <Text className="text-muted-foreground text-sm">
              Spendy only reads new SMS from the senders you add below. OTPs and non-transaction
              messages are ignored.
            </Text>
          </View>
          <Button onPress={() => void requestSmsPermission()}>
            <Text>Allow SMS access</Text>
          </Button>
        </View>
      ) : null}

      {smsMode !== 'off' ? (
        <View className="gap-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              Trusted senders ({senders.length})
            </Text>
            <View className="flex-row gap-2">
              {smsReader?.isAvailable || notificationReader?.isAvailable ? (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={scanner.isScanning}
                  onPress={() => void scanner.scanNow()}
                >
                  <Text>Scan now</Text>
                </Button>
              ) : null}
              <Button size="sm" onPress={openAddSheet}>
                <Text>Add sender</Text>
              </Button>
            </View>
          </View>

          {scanner.lastSummary ? (
            <Text className="text-muted-foreground text-xs">
              Last scan: {scanner.lastSummary.found} new transaction
              {scanner.lastSummary.found === 1 ? '' : 's'} found
            </Text>
          ) : null}

          {scanner.lastError ? (
            <Text className="text-destructive text-xs">Scan error: {scanner.lastError}</Text>
          ) : null}

          {senders.length === 0 ? (
            <View className="bg-card border-border gap-2 rounded-lg border p-4">
              <Text className="font-medium">No senders added yet</Text>
              <Text className="text-muted-foreground text-sm">
                Add a sender like bKash, Nagad, or CityBank and link it to an account. Only new SMS
                arriving after you add it will be read.
              </Text>
            </View>
          ) : (
            <View className="gap-2.5">
              {senders.map((sender) => {
                const account = accountById.get(sender.accountId)
                const subtitle = account
                  ? `${account.name} (${account.asset})${sender.label ? ` · ${sender.label}` : ''}`
                  : (sender.label ?? 'Linked account')
                return (
                  <ListRow
                    key={sender.id}
                    title={sender.senderAddress}
                    subtitle={subtitle}
                    leading={
                      <AccountMark
                        icon={account?.icon ?? 'message-square'}
                        color={account?.color}
                      />
                    }
                    trailing={
                      <View className="flex-row items-center gap-2">
                        <Switch
                          checked={sender.enabled}
                          onCheckedChange={(val) => toggleSender.mutate({ sender, enabled: val })}
                          aria-label={`Toggle ${sender.senderAddress}`}
                        />
                      </View>
                    }
                    onPress={() => openEditSheet(sender)}
                  />
                )
              })}
            </View>
          )}
        </View>
      ) : null}

      {smsMode !== 'off' ? (
        <View className="gap-3">
          {notificationReader?.isAvailable && hasNotifPermission === false ? (
            <View className="bg-card border-border gap-3 rounded-lg border p-4">
              <View className="gap-1">
                <Text className="font-medium">Allow notification access</Text>
                <Text className="text-muted-foreground text-sm">
                  Spendy only captures notifications from the apps you link below. All other
                  notifications are ignored.
                </Text>
              </View>
              <Button onPress={() => void notificationReader.openPermissionSettings()}>
                <Text>Open notification access</Text>
              </Button>
            </View>
          ) : null}

          <View className="flex-row items-center justify-between">
            <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              Watched apps ({apps.length})
            </Text>
            <Button size="sm" onPress={openAddAppSheet}>
              <Text>Add app</Text>
            </Button>
          </View>

          {apps.length === 0 ? (
            <View className="bg-card border-border gap-2 rounded-lg border p-4">
              <Text className="font-medium">No apps linked yet</Text>
              <Text className="text-muted-foreground text-sm">
                Link an app like RedotPay to a Spendy account to auto-read its push notifications.
              </Text>
            </View>
          ) : (
            <View className="gap-2.5">
              {apps.map((app) => {
                const account = accountById.get(app.accountId)
                const subtitle = account
                  ? `${account.name} (${account.asset})${app.label ? ` · ${app.label}` : ''}`
                  : (app.label ?? app.packageName)
                return (
                  <ListRow
                    key={app.id}
                    title={app.appName}
                    subtitle={subtitle}
                    leading={<AccountMark icon={account?.icon ?? 'bell'} color={account?.color} />}
                    trailing={
                      <Switch
                        checked={app.enabled}
                        onCheckedChange={(val) => toggleApp.mutate({ app, enabled: val })}
                        aria-label={`Toggle ${app.appName}`}
                      />
                    }
                    onPress={() => openEditAppSheet(app)}
                  />
                )
              })}
            </View>
          )}

          {notificationReader?.isAvailable ? (
            <View className="bg-card border-border gap-2 rounded-lg border p-3.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  Captured on this phone ({bufferedNotifs.length})
                </Text>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void notificationReader.openPermissionSettings()}
                >
                  <Text className="text-link text-xs font-semibold">Open access</Text>
                </Button>
              </View>
              {hasNotifPermission === true && isListenerConnected === false ? (
                <View className="bg-secondary/70 border-border gap-2 rounded-md border p-3">
                  <Text className="text-muted-foreground text-xs leading-4">
                    Android paused the background notification listener. Tap Reconnect or toggle
                    Spendy off &amp; on in Notification access.
                  </Text>
                  <View className="flex-row gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => void reconnectNotificationListener()}
                    >
                      <Text>Reconnect</Text>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => void notificationReader.openPermissionSettings()}
                    >
                      <Text className="text-link text-xs font-semibold">Open access</Text>
                    </Button>
                  </View>
                </View>
              ) : null}
              {bufferedNotifs.length === 0 ? (
                <Text className="text-muted-foreground text-xs leading-4">
                  No alerts buffered from watched apps yet. If you just enabled Notification access,
                  toggle Spendy off and back on in Android Notification access so Android binds the
                  listener.
                </Text>
              ) : (
                <View className="gap-2">
                  {bufferedNotifs.slice(0, 5).map((n) => (
                    <View
                      key={n.id}
                      className="border-border flex-row items-center justify-between gap-2 border-t pt-2"
                    >
                      <View className="min-w-0 flex-1">
                        <Text className="text-muted-foreground text-[11px]">
                          {n.packageName} ·{' '}
                          {new Date(n.postedAt).toLocaleString('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </Text>
                        <Text className="text-xs" numberOfLines={3}>
                          {n.body}
                        </Text>
                      </View>
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void scanner.importNotification(n)}
                      >
                        <Text>Import</Text>
                      </Button>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : null}
        </View>
      ) : null}

      <BottomSheet
        open={sheetOpen && !senderPickerOpen && !contactPickerOpen}
        onClose={() => {
          if (!upsertSender.isPending) {
            setSenderPickerOpen(false)
            setContactPickerOpen(false)
            setSheetOpen(false)
          }
        }}
        label={editing ? 'Edit SMS sender' : 'Add SMS sender'}
      >
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            {editing ? 'Edit SMS sender' : 'Add SMS sender'}
          </Text>

          <FormInput
            control={form.control}
            name="senderAddress"
            label="Sender ID or number"
            placeholder="e.g. bKash, CityBank, 16247"
            autoFocus={!editing}
          />

          {accountSuggestion.suggestions.length > 0 ? (
            <Button variant="secondary" size="sm" onPress={() => setSenderPickerOpen(true)}>
              <Icon name="message-square" size={14} className="text-foreground" />
              <Text>
                {accountSuggestion.askFromList
                  ? 'Choose SMS sender'
                  : 'Choose from suggested & recent senders'}
              </Text>
            </Button>
          ) : null}

          {readPhoneContacts ? (
            <Button variant="secondary" size="sm" onPress={() => setContactPickerOpen(true)}>
              <Icon name="user-plus" size={14} className="text-foreground" />
              <Text>Pick from contacts</Text>
            </Button>
          ) : null}

          <Controller
            control={form.control}
            name="accountId"
            render={({ field, fieldState }) => (
              <Field label="Linked Spendy account" error={fieldState.error?.message}>
                <AccountChips
                  accounts={liveAccounts}
                  selectedId={field.value}
                  selectedAsset={accountById.get(field.value)?.asset}
                  onPick={(id) => {
                    field.onChange(id)
                    const acct = accountById.get(id)
                    if (!editing && acct) {
                      const next = suggestSmsSenderForAccount({
                        accountName: acct.name,
                        accountType: acct.type,
                        recentSenders,
                      })
                      form.setValue('senderAddress', next.defaultSender ?? '', {
                        shouldValidate: form.formState.isSubmitted,
                      })
                    }
                  }}
                />
              </Field>
            )}
          />

          <FormInput
            control={form.control}
            name="label"
            label="Label (optional)"
            placeholder="e.g. Personal bKash"
          />

          <Text className="text-muted-foreground text-xs">
            Only new SMS arriving after you save this sender will be scanned.
          </Text>

          <View className="flex-row gap-3">
            {editing ? (
              <Button
                variant="destructive"
                className="flex-1"
                disabled={upsertSender.isPending || deleteSender.isPending}
                loading={deleteSender.isPending}
                onPress={() => {
                  void deleteSender.mutateAsync(editing.id).then(() => setSheetOpen(false))
                }}
              >
                <Text>Remove</Text>
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={upsertSender.isPending}
                onPress={() => setSheetOpen(false)}
              >
                <Text>Cancel</Text>
              </Button>
            )}
            <Button
              className="flex-1"
              loading={upsertSender.isPending}
              onPress={() => void handleSaveSender()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      <BottomSheet
        open={appSheetOpen && !appPickerOpen}
        onClose={() => {
          if (!upsertApp.isPending) {
            setAppPickerOpen(false)
            setAppSheetOpen(false)
          }
        }}
        label={editingApp ? 'Edit watched app' : 'Add watched app'}
      >
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            {editingApp ? 'Edit watched app' : 'Add watched app'}
          </Text>

          {installedApps.length > 0 ? (
            <Field label="Installed app" error={appForm.formState.errors.packageName?.message}>
              <PressableScale
                onPress={() => setAppPickerOpen(true)}
                className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
              >
                <AccountMark icon="bell" />
                <View className="min-w-0 flex-1">
                  <Text
                    className={
                      appForm.watch('packageName') ? 'font-medium' : 'text-muted-foreground'
                    }
                    numberOfLines={1}
                  >
                    {appForm.watch('packageName')
                      ? appForm.watch('appName') || appForm.watch('packageName')
                      : 'Pick an installed app'}
                  </Text>
                  {appForm.watch('packageName') ? (
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {appForm.watch('packageName')}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-right" size={18} className="text-muted-foreground" />
              </PressableScale>
            </Field>
          ) : (
            <>
              <FormInput
                control={appForm.control}
                name="appName"
                label="App name"
                placeholder="e.g. RedotPay"
                autoFocus={!editingApp}
              />
              <FormInput
                control={appForm.control}
                name="packageName"
                label="Android package name"
                placeholder="e.g. com.redotpay.app"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          )}

          <Controller
            control={appForm.control}
            name="accountId"
            render={({ field, fieldState }) => (
              <Field label="Linked Spendy account" error={fieldState.error?.message}>
                <AccountChips
                  accounts={nonCashAccounts}
                  selectedId={field.value}
                  selectedAsset={accountById.get(field.value)?.asset}
                  onPick={(id) => field.onChange(id)}
                />
              </Field>
            )}
          />

          <FormInput
            control={appForm.control}
            name="label"
            label="Label (optional)"
            placeholder="e.g. RedotPay Card"
          />

          <Text className="text-muted-foreground text-xs">
            Only new notifications arriving after you save this app will be read.
          </Text>

          <View className="flex-row gap-3">
            {editingApp ? (
              <Button
                variant="destructive"
                className="flex-1"
                disabled={upsertApp.isPending || deleteApp.isPending}
                loading={deleteApp.isPending}
                onPress={() => {
                  void deleteApp.mutateAsync(editingApp.id).then(() => setAppSheetOpen(false))
                }}
              >
                <Text>Remove</Text>
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={upsertApp.isPending}
                onPress={() => setAppSheetOpen(false)}
              >
                <Text>Cancel</Text>
              </Button>
            )}
            <Button
              className="flex-1"
              loading={upsertApp.isPending}
              onPress={() => void handleSaveApp()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      <SmsSenderPickerSheet
        open={sheetOpen && senderPickerOpen}
        onClose={() => setSenderPickerOpen(false)}
        senders={accountSuggestion.suggestions}
        selectedSender={form.watch('senderAddress')}
        onPick={(addr) => form.setValue('senderAddress', addr, { shouldValidate: true })}
      />

      {readPhoneContacts ? (
        <PhoneContactPickerSheet
          open={sheetOpen && contactPickerOpen}
          onClose={() => setContactPickerOpen(false)}
          onPick={(c) => {
            form.setValue('senderAddress', c.phone, { shouldValidate: true })
            if (!form.getValues('label')) {
              form.setValue('label', c.name)
            }
          }}
        />
      ) : null}

      <InstalledAppPickerSheet
        open={appSheetOpen && appPickerOpen}
        onClose={() => setAppPickerOpen(false)}
        apps={appSuggestion.sortedApps}
        selectedPackageName={appForm.watch('packageName')}
        onPick={(app) => {
          appForm.setValue('packageName', app.packageName, { shouldValidate: true })
          appForm.setValue('appName', app.appName, { shouldValidate: true })
        }}
      />
    </Screen>
  )
}
