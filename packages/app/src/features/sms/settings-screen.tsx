import {
  normalizeSmsSender,
  SMS_PARSE_MODES,
  smsSenderFormSchema,
  suggestSmsSenderForAccount,
  type SmsParseMode,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  Choice,
  Field,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Controller } from 'react-hook-form'
import { Platform, ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { SmsSender } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useServices } from '../../provider/services'
import { useAccounts, type Account } from '../accounts/hooks'
import { useProfile, useUpdateProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'
import {
  useDeleteSmsSender,
  useSmsScanner,
  useSmsSenders,
  useToggleSmsSender,
  useUpsertSmsSender,
} from './hooks'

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

/** Transactional SMS configuration (F51). Route /settings/sms on both apps. */
export function SmsSettingsScreen() {
  const router = useAppRouter()
  const { smsReader, readPhoneContacts } = useServices()
  const profile = useProfile().data
  const updateProfile = useUpdateProfile()
  const sendersQuery = useSmsSenders()
  const accountsQuery = useAccounts()
  const upsertSender = useUpsertSmsSender()
  const toggleSender = useToggleSmsSender()
  const deleteSender = useDeleteSmsSender()
  const scanner = useSmsScanner()
  const toast = useToast()

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const isAndroid = Platform.OS === 'android' || Boolean(smsReader)

  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [recentSenders, setRecentSenders] = useState<string[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<SmsSender | undefined>(undefined)

  const liveAccounts = useMemo(
    () =>
      (accountsQuery.data ?? []).filter(
        (a) => !a.archived && (a.asset === 'BDT' || a.asset === 'USD'),
      ),
    [accountsQuery.data],
  )
  const accountById = useMemo(
    () => new Map<string, Account>(liveAccounts.map((a) => [a.id, a])),
    [liveAccounts],
  )

  useEffect(() => {
    if (!smsReader?.isAvailable) return
    void smsReader.hasPermission().then((granted) => {
      setHasPermission(granted)
      if (granted) {
        void smsReader.listRecentSenders(20).then(setRecentSenders).catch(() => {})
      }
    })
  }, [smsReader])

  const requestSmsPermission = async () => {
    if (!smsReader) return
    const granted = await smsReader.requestPermission()
    setHasPermission(granted)
    if (granted) {
      void smsReader.listRecentSenders(20).then(setRecentSenders).catch(() => {})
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
    form.reset({
      senderAddress: sender.senderAddress,
      accountId: sender.accountId,
      label: sender.label ?? '',
    })
    setSheetOpen(true)
  }

  const pickFromContacts = async () => {
    if (!readPhoneContacts) return
    try {
      const contacts = await readPhoneContacts()
      const withPhone = contacts.find((c) => c.phone)
      if (!withPhone?.phone) {
        toast.show({ message: 'No phone numbers found in contacts.' })
        return
      }
      form.setValue('senderAddress', withPhone.phone, { shouldValidate: true })
      if (!form.getValues('label')) {
        form.setValue('label', withPhone.name)
      }
    } catch (err) {
      toast.show({ message: err instanceof Error ? err.message : 'Could not read contacts' })
    }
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

  if (!isAndroid) {
    return (
      <Screen className="gap-6">
        <ScreenHeader title="Transactional SMS" onBack={() => router.back(ROUTES.settings)} />
        <View className="bg-card border-border gap-2 rounded-lg border p-4">
          <Text className="font-medium">Android only</Text>
          <Text className="text-muted-foreground text-sm">
            Reading bank and bKash SMS is available on the Spendy Android app.
          </Text>
        </View>
      </Screen>
    )
  }

  const senders = sendersQuery.data ?? []

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Transactional SMS" onBack={() => router.back(ROUTES.settings)} />

      {!smsReader?.isAvailable ? (
        <View className="bg-secondary/70 border-border gap-1.5 rounded-lg border p-4">
          <Text className="font-medium">App update required</Text>
          <Text className="text-muted-foreground text-sm">
            This Android build doesn&apos;t include the native SMS reader yet. Install the latest
            APK build to scan SMS automatically.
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
              onPress={() => updateProfile.mutate({ sms_parse_mode: mode })}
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
              {smsReader?.isAvailable ? (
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
                  : sender.label ?? 'Linked account'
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
                          onCheckedChange={(val) =>
                            toggleSender.mutate({ sender, enabled: val })
                          }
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

      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          if (!upsertSender.isPending) setSheetOpen(false)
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
            <View className="gap-1.5">
              <Text className="text-muted-foreground text-xs font-medium">
                {accountSuggestion.askFromList
                  ? 'Choose SMS sender'
                  : 'Suggested & recent SMS senders'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {accountSuggestion.suggestions.map((addr) => (
                    <Chip
                      key={addr}
                      label={addr}
                      selected={
                        normalizeSmsSender(form.watch('senderAddress')) ===
                        normalizeSmsSender(addr)
                      }
                      onPress={() =>
                        form.setValue('senderAddress', addr, { shouldValidate: true })
                      }
                    />
                  ))}
                </View>
              </ScrollView>
            </View>
          ) : null}

          {readPhoneContacts ? (
            <Button variant="secondary" size="sm" onPress={() => void pickFromContacts()}>
              <Icon name="user-plus" size={14} className="text-foreground" />
              <Text>Pick from contacts</Text>
            </Button>
          ) : null}

          <Controller
            control={form.control}
            name="accountId"
            render={({ field, fieldState }) => (
              <Field label="Linked Spendy account" error={fieldState.error?.message}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View className="flex-row gap-2">
                    {liveAccounts.map((acct) => (
                      <Chip
                        key={acct.id}
                        label={`${acct.name} (${acct.asset})`}
                        selected={field.value === acct.id}
                        onPress={() => {
                          field.onChange(acct.id)
                          if (!editing) {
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
                    ))}
                  </View>
                </ScrollView>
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
    </Screen>
  )
}
