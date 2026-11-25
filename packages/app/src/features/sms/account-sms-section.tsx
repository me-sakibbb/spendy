import {
  normalizeSmsSender,
  smsSenderFormSchema,
  suggestSmsSenderForAccount,
  type SmsParseMode,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  Icon,
  ListRow,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { SmsSender } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useServices } from '../../provider/services'
import type { AccountView } from '../accounts/hooks'
import { useProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'
import {
  useDeleteSmsSender,
  useSmsSenders,
  useToggleSmsSender,
  useUpsertSmsSender,
} from './hooks'

/**
 * Per-account transactional SMS sender section inside non-cash fiat accounts (F51).
 * Auto-suggests matching senders for mobile wallets (bKash, Rocket, Nagad, etc.) and prompts
 * bank accounts to pick from the SMS sender list.
 */
export function AccountSmsSection({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const { smsReader, readPhoneContacts } = useServices()
  const profile = useProfile().data
  const sendersQuery = useSmsSenders()
  const upsertSender = useUpsertSmsSender()
  const toggleSender = useToggleSmsSender()
  const deleteSender = useDeleteSmsSender()
  const toast = useToast()

  const isAndroid = Platform.OS === 'android' || Boolean(smsReader)
  const isEligible =
    isAndroid &&
    !account.archived &&
    account.type !== 'cash' &&
    account.type !== 'crypto_exchange' &&
    account.type !== 'stock_broker' &&
    (account.asset === 'BDT' || account.asset === 'USD')

  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [recentSenders, setRecentSenders] = useState<string[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<SmsSender | undefined>(undefined)

  useEffect(() => {
    if (!isEligible || !smsReader?.isAvailable) return
    void smsReader.hasPermission().then((granted) => {
      setHasPermission(granted)
      if (granted) {
        void smsReader.listRecentSenders(25).then(setRecentSenders).catch(() => {})
      }
    })
  }, [isEligible, smsReader])

  const accountSenders = useMemo(
    () => (sendersQuery.data ?? []).filter((s) => s.accountId === account.id),
    [sendersQuery.data, account.id],
  )

  const suggestion = useMemo(
    () =>
      suggestSmsSenderForAccount({
        accountName: account.name,
        accountType: account.type,
        recentSenders,
      }),
    [account.name, account.type, recentSenders],
  )

  const form = useZodForm(smsSenderFormSchema, {
    senderAddress: '',
    accountId: account.id,
    label: '',
  })

  if (!isEligible) return null

  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'

  const openAddSheet = () => {
    setEditing(undefined)
    form.reset({
      senderAddress: suggestion.defaultSender ?? '',
      accountId: account.id,
      label: '',
    })
    setSheetOpen(true)
  }

  const openEditSheet = (sender: SmsSender) => {
    setEditing(sender)
    form.reset({
      senderAddress: sender.senderAddress,
      accountId: account.id,
      label: sender.label ?? '',
    })
    setSheetOpen(true)
  }

  const requestSmsPermission = async () => {
    if (!smsReader) return
    const granted = await smsReader.requestPermission()
    setHasPermission(granted)
    if (granted) {
      const list = await smsReader.listRecentSenders(25).catch(() => [])
      setRecentSenders(list)
    } else {
      toast.show({ message: 'SMS permission is needed to load your recent senders.' })
    }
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

  const handleSave = form.handleSubmit(async (values) => {
    await upsertSender.mutateAsync({
      existing: editing,
      senderAddress: values.senderAddress,
      accountId: account.id,
      label: values.label || null,
    })
    setSheetOpen(false)
  })

  return (
    <View className="gap-2.5">
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-semibold tracking-tight">Transactional SMS</Text>
        <Button variant="ghost" size="sm" onPress={openAddSheet}>
          <Text className="text-link font-semibold">+ Add sender</Text>
        </Button>
      </View>

      {smsMode === 'off' ? (
        <ListRow
          title="SMS reading is Off"
          subtitle="Tap to enable Smart AI or Private SMS reading in Settings"
          leading={<AccountMark icon="message-square" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.smsSettings)}
        />
      ) : null}

      {accountSenders.length === 0 ? (
        <ListRow
          title="Auto-read SMS for this account"
          subtitle={
            suggestion.defaultSender
              ? `Link "${suggestion.defaultSender}" to log new transactions automatically`
              : 'Pick your bank or card SMS sender to log new transactions'
          }
          leading={<AccountMark icon="message-square" />}
          trailing={<Icon name="plus" size={18} className="text-muted-foreground" />}
          onPress={openAddSheet}
        />
      ) : (
        <View className="gap-2">
          {accountSenders.map((sender) => (
            <ListRow
              key={sender.id}
              title={sender.senderAddress}
              subtitle={sender.label ?? 'Reads new SMS into this account'}
              leading={<AccountMark icon="message-square" />}
              trailing={
                <Switch
                  checked={sender.enabled}
                  onCheckedChange={(val) => toggleSender.mutate({ sender, enabled: val })}
                  aria-label={`Toggle ${sender.senderAddress}`}
                />
              }
              onPress={() => openEditSheet(sender)}
            />
          ))}
        </View>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          if (!upsertSender.isPending) setSheetOpen(false)
        }}
        label={editing ? 'Edit SMS sender' : 'Add SMS sender'}
      >
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            {editing ? 'Edit SMS sender' : `Link SMS to ${account.name}`}
          </Text>

          <FormInput
            control={form.control}
            name="senderAddress"
            label="Sender ID or number"
            placeholder={
              suggestion.defaultSender ? `e.g. ${suggestion.defaultSender}` : 'e.g. CityBank, 16247'
            }
            autoFocus={!editing && !suggestion.defaultSender}
          />

          {suggestion.suggestions.length > 0 ? (
            <View className="gap-1.5">
              <Text className="text-muted-foreground text-xs font-medium">
                {suggestion.askFromList
                  ? "Choose your bank's SMS sender"
                  : 'Suggested & recent SMS senders'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {suggestion.suggestions.map((addr) => (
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

          {smsReader?.isAvailable && hasPermission === false ? (
            <Button variant="secondary" size="sm" onPress={() => void requestSmsPermission()}>
              <Icon name="message-square" size={14} className="text-foreground" />
              <Text>Allow SMS access to load your senders</Text>
            </Button>
          ) : null}

          {readPhoneContacts ? (
            <Button variant="secondary" size="sm" onPress={() => void pickFromContacts()}>
              <Icon name="user-plus" size={14} className="text-foreground" />
              <Text>Pick from contacts</Text>
            </Button>
          ) : null}

          <FormInput
            control={form.control}
            name="label"
            label="Label (optional)"
            placeholder={`e.g. ${account.name} alerts`}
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
              onPress={() => void handleSave()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>
    </View>
  )
}
