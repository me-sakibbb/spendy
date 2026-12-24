import {
  notificationAppFormSchema,
  suggestNotificationAppForAccount,
  type SmsParseMode,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Field,
  Icon,
  ListRow,
  PressableScale,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { AppState, type AppStateStatus, Platform, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { NotificationApp } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useServices, type InstalledApp } from '../../provider/services'
import type { AccountView } from '../accounts/hooks'
import { useProfile } from '../profile/hooks'
import {
  useDeleteNotificationApp,
  useNotificationApps,
  useToggleNotificationApp,
  useUpsertNotificationApp,
} from './hooks'
import { InstalledAppPickerSheet } from './pickers'

/**
 * Per-account Android app notification listener section inside all non-cash accounts (F51).
 * Allows linking installed apps (e.g. RedotPay) to an account and toggling them on/off.
 */
export function AccountNotificationSection({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const { notificationReader } = useServices()
  const profile = useProfile().data
  const appsQuery = useNotificationApps()
  const upsertApp = useUpsertNotificationApp()
  const toggleApp = useToggleNotificationApp()
  const deleteApp = useDeleteNotificationApp()

  const isAndroid = Platform.OS === 'android' || Boolean(notificationReader)
  const isEligible = isAndroid && !account.archived && account.type !== 'cash'

  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [installedApps, setInstalledApps] = useState<InstalledApp[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [appPickerOpen, setAppPickerOpen] = useState(false)
  const [editing, setEditing] = useState<NotificationApp | undefined>(undefined)

  useEffect(() => {
    if (!isEligible || !notificationReader?.isAvailable) return
    const refreshStatus = () => {
      void notificationReader
        .hasPermission()
        .then(setHasPermission)
        .catch(() => {})
    }
    refreshStatus()
    void notificationReader
      .listInstalledApps()
      .then(setInstalledApps)
      .catch(() => {})
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') refreshStatus()
    })
    return () => sub.remove()
  }, [isEligible, notificationReader])

  const accountApps = useMemo(
    () => (appsQuery.data ?? []).filter((a) => a.accountId === account.id),
    [appsQuery.data, account.id],
  )

  const suggestion = useMemo(
    () =>
      suggestNotificationAppForAccount({
        accountName: account.name,
        installedApps,
      }),
    [account.name, installedApps],
  )

  const form = useZodForm(notificationAppFormSchema, {
    packageName: '',
    appName: '',
    accountId: account.id,
    label: '',
  })

  if (!isEligible) return null

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const selectedAppName = form.watch('appName')
  const selectedPackageName = form.watch('packageName')

  const openAddSheet = () => {
    setEditing(undefined)
    setAppPickerOpen(false)
    form.reset({
      packageName: suggestion.defaultApp?.packageName ?? '',
      appName: suggestion.defaultApp?.appName ?? '',
      accountId: account.id,
      label: '',
    })
    setSheetOpen(true)
  }

  const openEditSheet = (app: NotificationApp) => {
    setEditing(app)
    setAppPickerOpen(false)
    form.reset({
      packageName: app.packageName,
      appName: app.appName,
      accountId: account.id,
      label: app.label ?? '',
    })
    setSheetOpen(true)
  }

  const handleSave = form.handleSubmit(async (values) => {
    await upsertApp.mutateAsync({
      existing: editing,
      packageName: values.packageName,
      appName: values.appName,
      accountId: account.id,
      label: values.label || null,
    })
    setSheetOpen(false)
  })

  return (
    <View className="gap-2.5">
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-semibold tracking-tight">App notifications</Text>
        <Button variant="ghost" size="sm" onPress={openAddSheet}>
          <Text className="text-link font-semibold">+ Link app</Text>
        </Button>
      </View>

      {smsMode === 'off' ? (
        <ListRow
          title="Auto-read is Off"
          subtitle="Tap to enable Smart AI or Private reading in Settings"
          leading={<AccountMark icon="bell" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.smsSettings)}
        />
      ) : null}

      {accountApps.length === 0 ? (
        <ListRow
          title="Auto-read notifications for this account"
          subtitle={
            suggestion.defaultApp
              ? `Link "${suggestion.defaultApp.appName}" to log new transactions automatically`
              : 'Pick an installed app (e.g. RedotPay) to log new transactions'
          }
          leading={<AccountMark icon="bell" />}
          trailing={<Icon name="plus" size={18} className="text-muted-foreground" />}
          onPress={openAddSheet}
        />
      ) : (
        <View className="gap-2">
          {accountApps.map((app) => (
            <ListRow
              key={app.id}
              title={app.appName}
              subtitle={app.label ?? app.packageName}
              leading={<AccountMark icon="bell" />}
              trailing={
                <Switch
                  checked={app.enabled}
                  onCheckedChange={(val) => toggleApp.mutate({ app, enabled: val })}
                  aria-label={`Toggle ${app.appName}`}
                />
              }
              onPress={() => openEditSheet(app)}
            />
          ))}
        </View>
      )}

      <BottomSheet
        open={sheetOpen && !appPickerOpen}
        onClose={() => {
          if (!upsertApp.isPending) {
            setAppPickerOpen(false)
            setSheetOpen(false)
          }
        }}
        label={editing ? 'Edit watched app' : 'Link app notifications'}
      >
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            {editing ? 'Edit watched app' : `Link app to ${account.name}`}
          </Text>

          {notificationReader?.isAvailable && hasPermission === false ? (
            <View className="bg-secondary/70 border-border gap-2.5 rounded-lg border p-3">
              <Text className="text-muted-foreground text-xs">
                Allow Notification Access in Android Settings so Spendy can capture alerts from your
                linked apps.
              </Text>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => void notificationReader.openPermissionSettings()}
              >
                <Icon name="bell" size={14} className="text-foreground" />
                <Text>Open notification access</Text>
              </Button>
            </View>
          ) : null}

          {installedApps.length > 0 ? (
            <Field label="Installed app" error={form.formState.errors.packageName?.message}>
              <PressableScale
                onPress={() => setAppPickerOpen(true)}
                className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
              >
                <AccountMark icon="bell" />
                <View className="min-w-0 flex-1">
                  <Text
                    className={selectedPackageName ? 'font-medium' : 'text-muted-foreground'}
                    numberOfLines={1}
                  >
                    {selectedPackageName
                      ? selectedAppName || selectedPackageName
                      : 'Pick an installed app'}
                  </Text>
                  {selectedPackageName ? (
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {selectedPackageName}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-right" size={18} className="text-muted-foreground" />
              </PressableScale>
            </Field>
          ) : (
            <>
              <FormInput
                control={form.control}
                name="appName"
                label="App name"
                placeholder="e.g. RedotPay"
                autoFocus={!editing}
              />
              <FormInput
                control={form.control}
                name="packageName"
                label="Android package name"
                placeholder="e.g. com.redotpay.app"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          )}

          <FormInput
            control={form.control}
            name="label"
            label="Label (optional)"
            placeholder={`e.g. ${account.name} alerts`}
          />

          <Text className="text-muted-foreground text-xs">
            Only new notifications arriving after you save this app will be read.
          </Text>

          <View className="flex-row gap-3">
            {editing ? (
              <Button
                variant="destructive"
                className="flex-1"
                disabled={upsertApp.isPending || deleteApp.isPending}
                loading={deleteApp.isPending}
                onPress={() => {
                  void deleteApp.mutateAsync(editing.id).then(() => setSheetOpen(false))
                }}
              >
                <Text>Remove</Text>
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={upsertApp.isPending}
                onPress={() => setSheetOpen(false)}
              >
                <Text>Cancel</Text>
              </Button>
            )}
            <Button
              className="flex-1"
              loading={upsertApp.isPending}
              onPress={() => void handleSave()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      <InstalledAppPickerSheet
        open={sheetOpen && appPickerOpen}
        onClose={() => setAppPickerOpen(false)}
        apps={suggestion.sortedApps}
        selectedPackageName={selectedPackageName}
        onPick={(app) => {
          form.setValue('packageName', app.packageName, { shouldValidate: true })
          form.setValue('appName', app.appName, { shouldValidate: true })
        }}
      />
    </View>
  )
}
