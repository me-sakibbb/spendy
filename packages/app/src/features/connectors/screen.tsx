import {
  CONNECTOR_CATALOG,
  connectorFormSchema,
  FIAT_CURRENCIES,
  formatMoney,
  type ConnectorCatalogItem,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  ConfirmDialog,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Platform, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { Connector } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useServices } from '../../provider/services'
import { useAccounts, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useToast } from '../toast/toast'
import { AccountChips } from '../transactions/components'
import {
  useConnectors,
  useDeleteConnector,
  useSyncRapidPassNfc,
  useToggleConnector,
  useUpsertConnector,
} from './hooks'

function formatRelativeSync(iso: string | null): string {
  if (!iso) return 'Not synced yet'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Not synced yet'
  return `Synced ${date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Dhaka',
  })}`
}

function parseMinor(raw: string | undefined): bigint | null {
  if (!raw || !/^\d+$/.test(raw)) return null
  return BigInt(raw)
}

/**
 * Connectors management screen (F56). Route /settings/connectors.
 * Lets users link Rapid Pass / MRT Pass (NFC tap + optional app notification watch)
 * and extensible external connectors into Home -> Pending transactions.
 */
export function ConnectorsScreen() {
  const router = useAppRouter()
  const { nfcReader, notificationReader } = useServices()
  const connectorsQuery = useConnectors()
  const accountsQuery = useAccounts()
  const upsertConnector = useUpsertConnector()
  const toggleConnector = useToggleConnector()
  const deleteConnector = useDeleteConnector()
  const syncNfc = useSyncRapidPassNfc()
  const toast = useToast()

  const isAndroid = Platform.OS === 'android' || Boolean(nfcReader?.isAvailable)

  const [nfcSupported, setNfcSupported] = useState(false)
  const [nfcEnabled, setNfcEnabled] = useState(true)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [editing, setEditing] = useState<Connector | undefined>(undefined)
  const [scanningConnector, setScanningConnector] = useState<Connector | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Connector | null>(null)

  useEffect(() => {
    if (!nfcReader?.isAvailable) return
    void nfcReader.isSupported().then(setNfcSupported)
    void nfcReader.isEnabled().then(setNfcEnabled)
  }, [nfcReader])

  const bdtAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => !a.archived && a.asset === 'BDT'),
    [accountsQuery.data],
  )
  const accountById = useMemo(
    () => new Map<string, Account>((accountsQuery.data ?? []).map((a) => [a.id, a])),
    [accountsQuery.data],
  )

  const form = useZodForm(connectorFormSchema, {
    displayName: 'Rapid Pass',
    accountId: '',
    fundingAccountId: null,
    watchAppNotifications: false,
  })

  const openNewRapidPass = (item: ConnectorCatalogItem) => {
    const defaultRp = bdtAccounts.find((a) => /rapid|mrt|metro/i.test(a.name)) ?? bdtAccounts[0]
    const defaultFunding =
      bdtAccounts.find(
        (a) => a.id !== defaultRp?.id && (a.type === 'mobile_wallet' || a.type === 'cash'),
      ) ??
      bdtAccounts.find((a) => a.id !== defaultRp?.id) ??
      null

    setEditing(undefined)
    form.reset({
      displayName: item.name.split(' / ')[0] ?? 'Rapid Pass',
      accountId: defaultRp?.id ?? '',
      fundingAccountId: defaultFunding?.id ?? null,
      watchAppNotifications: false,
    })
    // Never keep two React Native Modals open simultaneously on Android.
    setCatalogOpen(false)
    setSetupOpen(true)
  }

  const openEditConnector = (connector: Connector) => {
    setEditing(connector)
    form.reset({
      displayName: connector.displayName,
      accountId: connector.accountId,
      fundingAccountId: connector.fundingAccountId,
      watchAppNotifications: Boolean(connector.config.watchAppNotifications),
    })
    setSetupOpen(true)
  }

  const handleSave = form.handleSubmit(async (values) => {
    await upsertConnector.mutateAsync({
      existing: editing,
      provider: 'rapid_pass',
      displayName: values.displayName,
      accountId: values.accountId,
      fundingAccountId: values.fundingAccountId,
      watchAppNotifications: values.watchAppNotifications,
    })
    setSetupOpen(false)
    toast.show({ message: editing ? 'Connector updated' : 'Rapid Pass connected' })
  })

  const startNfcScan = async (connector: Connector) => {
    if (!nfcReader?.isAvailable) return
    setScanError(null)
    setScanningConnector(connector)
    const enabled = await nfcReader.isEnabled()
    setNfcEnabled(enabled)
    if (!enabled) return

    try {
      const result = await syncNfc.mutateAsync(connector)
      setScanningConnector(null)
      const balStr =
        result.balanceMinor !== null
          ? ` · Balance ${formatMoney(result.balanceMinor, 'BDT', FIAT_CURRENCIES.BDT.scale)}`
          : ''
      if (result.importedCount > 0) {
        toast.show({
          message: `Queued ${result.importedCount} ${result.importedCount === 1 ? 'item' : 'items'}${balStr}`,
        })
      } else {
        toast.show({
          message: `Up to date (0 new)${balStr}`,
        })
      }
    } catch (err) {
      const msg = errorMessage(err)
      if (!/cancelled/i.test(msg)) {
        setScanError(msg)
      }
    }
  }

  const closeNfcScan = () => {
    nfcReader?.cancelScan()
    setScanningConnector(null)
    setScanError(null)
  }

  const connectors = connectorsQuery.data ?? []

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Connectors" onBack={() => router.back(ROUTES.settings)} />

      <View className="bg-card border-border gap-2 rounded-lg border p-4">
        <Text className="text-sm font-medium">How connectors work</Text>
        <Text className="text-muted-foreground text-sm leading-5">
          Link external cards or apps to import trips and recharges into your Home Pending
          transactions queue — deduplicated automatically so nothing is logged twice.
        </Text>
      </View>

      <View className="gap-2.5">
        <View className="flex-row items-center justify-between">
          <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            Connected
          </Text>
          <Button size="sm" onPress={() => setCatalogOpen(true)}>
            <Icon name="plus" size={14} className="text-primary-foreground" />
            <Text>Add connector</Text>
          </Button>
        </View>

        {connectors.length === 0 ? (
          <View className="bg-card border-border items-center gap-2 rounded-lg border px-4 py-6">
            <AccountMark icon="train-front" />
            <Text className="text-sm font-medium">No connectors yet</Text>
            <Text className="text-muted-foreground text-center text-sm">
              Add Rapid Pass to tap your card via NFC and log Metro trips & recharges automatically.
            </Text>
          </View>
        ) : (
          connectors.map((connector) => {
            const account = accountById.get(connector.accountId)
            const funding = connector.fundingAccountId
              ? accountById.get(connector.fundingAccountId)
              : undefined
            const lastBal = parseMinor(connector.config.lastBalanceMinor)
            const balLabel =
              lastBal !== null
                ? `Balance ${formatMoney(lastBal, 'BDT', FIAT_CURRENCIES.BDT.scale)}`
                : null
            const subtitle = [
              account?.name ?? 'Account',
              funding ? `Recharges from ${funding.name}` : null,
              balLabel,
              formatRelativeSync(connector.lastSyncedAt),
            ]
              .filter(Boolean)
              .join(' · ')

            return (
              <View
                key={connector.id}
                className="bg-card border-border gap-3 rounded-lg border p-4"
              >
                <ListRow
                  title={connector.displayName}
                  subtitle={subtitle}
                  leading={<AccountMark icon="train-front" color={account?.color} />}
                  trailing={
                    <Switch
                      checked={connector.enabled}
                      onCheckedChange={(enabled) => toggleConnector.mutate({ connector, enabled })}
                      aria-label={`Toggle ${connector.displayName}`}
                    />
                  }
                  onPress={() => openEditConnector(connector)}
                />

                <View className="flex-row flex-wrap gap-2">
                  {isAndroid && nfcSupported ? (
                    <Button
                      size="sm"
                      disabled={!connector.enabled}
                      onPress={() => void startNfcScan(connector)}
                    >
                      <Icon name="wifi" size={14} className="text-primary-foreground" />
                      <Text>Tap card to sync</Text>
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => openEditConnector(connector)}
                  >
                    <Text>Configure</Text>
                  </Button>
                  <Button variant="ghost" size="sm" onPress={() => setDeleteTarget(connector)}>
                    <Text className="text-destructive">Remove</Text>
                  </Button>
                </View>
              </View>
            )
          })
        )}
      </View>

      {/* Connector catalog */}
      <BottomSheet open={catalogOpen} onClose={() => setCatalogOpen(false)} label="Add connector">
        <View className="gap-4">
          <View className="gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              Add connector
            </Text>
            <Text className="text-muted-foreground text-sm">
              Choose a service to import transactions into your Pending queue.
            </Text>
          </View>
          {CONNECTOR_CATALOG.map((item) => (
            <ListRow
              key={item.provider}
              title={item.name}
              subtitle={item.subtitle}
              leading={<AccountMark icon={item.icon} />}
              trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
              onPress={() => openNewRapidPass(item)}
            />
          ))}
        </View>
      </BottomSheet>

      {/* Rapid Pass setup / edit */}
      <BottomSheet
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        label={editing ? 'Edit Rapid Pass' : 'Connect Rapid Pass'}
      >
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            {editing ? 'Edit Rapid Pass' : 'Connect Rapid Pass'}
          </Text>

          <FormInput
            control={form.control}
            name="displayName"
            label="Connector name"
            placeholder="Rapid Pass"
            maxLength={60}
          />

          <View className="gap-1.5">
            <Text className="text-sm font-medium">Rapid Pass account (BDT)</Text>
            <AccountChips
              accounts={bdtAccounts}
              selectedId={form.watch('accountId')}
              onPick={(id) => form.setValue('accountId', id, { shouldValidate: true })}
            />
            {form.formState.errors.accountId?.message ? (
              <Text className="text-destructive text-xs">
                {form.formState.errors.accountId.message}
              </Text>
            ) : null}
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-medium">Default recharge funding account</Text>
            <Text className="text-muted-foreground text-xs">
              Recharges log as transfers from this account so only actual rides count as spending.
            </Text>
            <AccountChips
              accounts={bdtAccounts.filter((a) => a.id !== form.watch('accountId'))}
              selectedId={form.watch('fundingAccountId') ?? ''}
              onPick={(id) =>
                form.setValue('fundingAccountId', id || null, { shouldValidate: true })
              }
              leading={
                <Chip
                  label="Ask on review"
                  selected={!form.watch('fundingAccountId')}
                  onPress={() => form.setValue('fundingAccountId', null)}
                />
              }
            />
          </View>

          {isAndroid && notificationReader?.isAvailable ? (
            <ListRow
              title="Watch Rapid Pass notifications"
              subtitle="Also capture online recharge alerts from com.bd.rapidpass.app"
              trailing={
                <Switch
                  checked={Boolean(form.watch('watchAppNotifications'))}
                  onCheckedChange={(checked) => form.setValue('watchAppNotifications', checked)}
                  aria-label="Watch Rapid Pass notifications"
                />
              }
            />
          ) : null}

          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={upsertConnector.isPending}
              onPress={() => setSetupOpen(false)}
            >
              <Text>Cancel</Text>
            </Button>
            <Button
              className="flex-1"
              loading={upsertConnector.isPending}
              onPress={() => void handleSave()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      {/* NFC card scan sheet */}
      <BottomSheet
        open={Boolean(scanningConnector)}
        onClose={closeNfcScan}
        label="Tap Rapid Pass card"
      >
        <View className="items-center gap-4 py-2">
          <AccountMark icon="wifi" />
          <View className="items-center gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              {nfcEnabled ? 'Ready to scan' : 'NFC is turned off'}
            </Text>
            <Text className="text-muted-foreground text-center text-sm">
              {nfcEnabled
                ? 'Hold your Rapid Pass or MRT Pass against the back of your phone.'
                : 'Turn on NFC in your phone settings to read your Rapid Pass card.'}
            </Text>
          </View>

          {scanError ? (
            <Text className="text-destructive text-center text-sm">{scanError}</Text>
          ) : null}

          <View className="w-full flex-row gap-3">
            <Button variant="secondary" className="flex-1" onPress={closeNfcScan}>
              <Text>Cancel</Text>
            </Button>
            {!nfcEnabled ? (
              <Button
                className="flex-1"
                onPress={() => {
                  void nfcReader?.openSettings()
                }}
              >
                <Text>Open NFC Settings</Text>
              </Button>
            ) : scanError && scanningConnector ? (
              <Button className="flex-1" onPress={() => void startNfcScan(scanningConnector)}>
                <Text>Try again</Text>
              </Button>
            ) : null}
          </View>
        </View>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        title="Remove connector?"
        message={`Remove ${deleteTarget?.displayName ?? 'this connector'}? Existing confirmed transactions are kept.`}
        confirmLabel="Remove"
        destructive
        loading={deleteConnector.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          void deleteConnector.mutateAsync(deleteTarget.id).then(() => {
            setDeleteTarget(null)
            toast.show({ message: 'Connector removed' })
          })
        }}
      />
    </Screen>
  )
}
