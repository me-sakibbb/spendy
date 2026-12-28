import {
  BASE_CURRENCY,
  DISPLAY_CURRENCIES,
  EXPORT_RANGE_LABELS,
  EXPORT_RANGES,
  FIAT_CURRENCIES,
  formatMoney,
  initials,
  THEMES,
  type ExportRange,
  type FiatCurrency,
  type SmsParseMode,
  type ThemePreference,
} from '@spendy/core'
import {
  AccountMark,
  Avatar,
  BottomSheet,
  Button,
  Choice,
  Field,
  Icon,
  Input,
  ListRow,
  Screen,
  ScreenHeader,
  Switch,
  Text,
} from '@spendy/ui'
import { useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useServices } from '../../provider/services'
import { useSignOut } from '../auth/hooks'
import { useSession } from '../auth/session'
import { useConnectors } from '../connectors/hooks'
import { useIsAdmin, useProfile } from '../profile/hooks'
import {
  useEditDisplayName,
  useEditLowBalanceAlerts,
  useExportTransactionsCsv,
  useGeminiApiKey,
  usePreferenceSettings,
  useResetUserData,
} from './hooks'

const THEME_LABELS: Record<ThemePreference, { title: string; description: string }> = {
  system: { title: 'Match my device', description: 'Switches with your phone or browser' },
  light: { title: 'Light', description: 'Bright and crisp' },
  dark: { title: 'Dark', description: 'Easy on the eyes at night' },
}

const CURRENCY_LABELS: Record<FiatCurrency, { title: string; description: string }> = {
  BDT: { title: 'Bangladeshi Taka (৳)', description: 'Native base currency' },
  USD: { title: 'US Dollar ($)', description: "Converts totals at today's rate for display" },
}

const SMS_MODE_SHORT: Record<SmsParseMode, string> = {
  ai: 'Smart AI',
  on_device: 'Private (on-device)',
  off: 'Off',
}

/**
 * Profile and app settings (F30), opened from the top-bar avatar. Route /settings, outside tabs.
 * Recurring (F10) and app lock (F2) rows join with their features.
 */
export function SettingsScreen() {
  const router = useAppRouter()
  const profile = useProfile().data
  const name = profile?.display_name
  const smsMode = (profile?.sms_parse_mode as SmsParseMode | undefined) ?? 'off'
  const services = useServices()
  const showSmsRow =
    Platform.OS === 'android' || Boolean(services.smsReader || services.notificationReader)
  const email = useSession().session?.user.email
  const isAdmin = useIsAdmin()
  const { signOut, isPending: isSigningOut } = useSignOut()
  const { reset, isPending: isResetting } = useResetUserData()
  const editName = useEditDisplayName()
  const geminiKey = useGeminiApiKey()
  const lowAlerts = useEditLowBalanceAlerts()
  const prefs = usePreferenceSettings()
  const csvExport = useExportTransactionsCsv()
  const connectors = useConnectors().data ?? []
  const enabledConnectors = connectors.filter((c) => c.enabled).length

  const [themeOpen, setThemeOpen] = useState(false)
  const [currencyOpen, setCurrencyOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportRange, setExportRange] = useState<ExportRange>('this_month')
  const [includeOtherKinds, setIncludeOtherKinds] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const handleConfirmReset = () => {
    void reset().then(() => setConfirmOpen(false))
  }

  const handleExport = () => {
    void csvExport.exportCsv({ range: exportRange, includeOtherKinds }).then(() => {
      setExportOpen(false)
    })
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Settings" onBack={() => router.back(ROUTES.home)} />

      <ListRow
        title={name ?? 'Your profile'}
        subtitle={email}
        leading={<Avatar initials={initials(name)} />}
        trailing={<Icon name="pencil" size={16} className="text-muted-foreground" />}
        onPress={editName.openSheet}
      />

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Preferences
        </Text>
        <ListRow
          title="Appearance"
          subtitle={THEME_LABELS[prefs.theme].title}
          leading={<AccountMark icon={prefs.theme === 'dark' ? 'moon' : 'sun'} />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => setThemeOpen(true)}
        />
        <ListRow
          title="Display currency"
          subtitle={CURRENCY_LABELS[prefs.displayCurrency].title}
          leading={<AccountMark icon="banknote" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => setCurrencyOpen(true)}
        />
        <ListRow
          title="Low balance alerts"
          subtitle={lowAlerts.subtitle}
          leading={<AccountMark icon="alert-circle" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={lowAlerts.openSheet}
        />
        <ListRow
          title="Smart suggestions"
          subtitle={
            prefs.cloudAiEnabled
              ? 'Cloud AI enabled for insights and smart parsing'
              : 'Off — everything stays on-device'
          }
          leading={<AccountMark icon={prefs.cloudAiEnabled ? 'cloud' : 'cloud-off'} />}
          trailing={
            <Switch
              checked={prefs.cloudAiEnabled}
              onCheckedChange={prefs.setCloudAiEnabled}
              aria-label="Smart suggestions"
            />
          }
        />
        <ListRow
          title="Google AI API key"
          subtitle={
            geminiKey.hasKey
              ? `Saved (${geminiKey.maskedKey})`
              : 'Paste your Gemini API key for smarter auto-transactions'
          }
          leading={<AccountMark icon="key-round" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={geminiKey.openSheet}
        />
        {showSmsRow ? (
          <ListRow
            title="Auto-read transactions"
            subtitle={SMS_MODE_SHORT[smsMode]}
            leading={<AccountMark icon="message-square" />}
            trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
            onPress={() => router.push(ROUTES.smsSettings)}
          />
        ) : null}
        <ListRow
          title="Connectors"
          subtitle={
            enabledConnectors > 0 ? `${enabledConnectors} connected` : 'Rapid Pass & external apps'
          }
          leading={<AccountMark icon="train-front" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.connectors)}
        />
      </View>

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Organize
        </Text>
        <ListRow
          title="Recurring bills & income"
          subtitle="Rent, utilities, subscriptions and salary"
          leading={<AccountMark icon="repeat" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.recurring)}
        />
        <ListRow
          title="Categories"
          subtitle="Add, rename, archive and reorder"
          leading={<AccountMark icon="tag" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.categories)}
        />
        <ListRow
          title="Contacts"
          subtitle="People you lend to or borrow from"
          leading={<AccountMark icon="users" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.contacts)}
        />
      </View>

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Data
        </Text>
        <ListRow
          title="Export transactions (CSV)"
          subtitle={
            Platform.OS === 'web'
              ? 'Download a spreadsheet of your transactions'
              : 'Export and share a CSV of your transactions'
          }
          leading={<AccountMark icon="download" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => setExportOpen(true)}
        />
      </View>

      {Platform.OS === 'web' && isAdmin ? (
        <View className="gap-2.5">
          <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            Administration
          </Text>
          <ListRow
            title="Admin panel"
            subtitle="Manage catalog templates, fee presets and users"
            leading={<AccountMark icon="shield" />}
            trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
            onPress={() => router.push(ROUTES.admin)}
          />
        </View>
      ) : null}

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Danger zone
        </Text>
        <ListRow
          title="Reset all data"
          subtitle="Delete all transactions, accounts, budgets, loans and contacts"
          leading={
            <View className="bg-destructive/10 h-10 w-10 items-center justify-center rounded-md">
              <Icon name="rotate-ccw" size={18} className="text-destructive" />
            </View>
          }
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => setConfirmOpen(true)}
        />
      </View>

      <Button variant="secondary" onPress={signOut} loading={isSigningOut}>
        <Text>Sign out</Text>
      </Button>

      {/* Google AI (Gemini) API key */}
      <BottomSheet open={geminiKey.open} onClose={geminiKey.closeSheet} label="Google AI API key">
        <View className="gap-4">
          <View className="gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              Google AI API key
            </Text>
            <Text className="text-muted-foreground text-sm">
              Used server-side for Gemini auto-transaction parsing (falls back to Groq if blank).{' '}
              {geminiKey.hasKey ? `Current key: ${geminiKey.maskedKey}.` : ''}
            </Text>
          </View>
          <Field label="Gemini API key" error={geminiKey.error ?? undefined}>
            <Input
              value={geminiKey.draft}
              onChangeText={geminiKey.setDraft}
              placeholder={geminiKey.hasKey ? 'Paste new key to replace' : 'AIza...'}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              maxLength={256}
              onSubmitEditing={() => void geminiKey.save()}
            />
          </Field>
          <View className="flex-row gap-3">
            {geminiKey.hasKey ? (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={geminiKey.isPending}
                onPress={() => void geminiKey.clear()}
              >
                <Text>Remove key</Text>
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={geminiKey.isPending}
                onPress={geminiKey.closeSheet}
              >
                <Text>Cancel</Text>
              </Button>
            )}
            <Button
              className="flex-1"
              loading={geminiKey.isPending}
              onPress={() => void geminiKey.save()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      {/* Edit display name */}
      <BottomSheet open={editName.open} onClose={editName.closeSheet} label="Edit name">
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            Edit name
          </Text>
          <Field label="Your name" error={editName.error ?? undefined}>
            <Input
              value={editName.draft}
              onChangeText={editName.setDraft}
              placeholder="e.g. Rina"
              autoFocus
              maxLength={60}
              onSubmitEditing={() => void editName.save()}
            />
          </Field>
          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={editName.isPending}
              onPress={editName.closeSheet}
            >
              <Text>Cancel</Text>
            </Button>
            <Button
              className="flex-1"
              loading={editName.isPending}
              onPress={() => void editName.save()}
            >
              <Text>Save</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      {/* Edit per-account low balance alerts */}
      <BottomSheet open={lowAlerts.open} onClose={lowAlerts.closeSheet} label="Low balance alerts">
        {lowAlerts.selectedAccount ? (
          <View className="gap-4">
            <View className="gap-1">
              <Text role="heading" className="text-lg font-semibold tracking-tight">
                {lowAlerts.selectedAccount.name}
              </Text>
              <Text className="text-muted-foreground text-sm">
                Show an alert on Home when this account drops below this BDT amount. Set 0 to turn
                off.
              </Text>
            </View>
            <Field label="Threshold (BDT ৳)" error={lowAlerts.error ?? undefined}>
              <Input
                value={lowAlerts.draft}
                onChangeText={lowAlerts.setDraft}
                placeholder="500"
                keyboardType="decimal-pad"
                autoFocus
                onSubmitEditing={() => void lowAlerts.save()}
              />
            </Field>
            <View className="flex-row flex-wrap gap-2">
              {[
                { label: 'Off', value: '0' },
                { label: '৳200', value: '200' },
                { label: '৳500', value: '500' },
                { label: '৳1,000', value: '1000' },
                { label: '৳2,000', value: '2000' },
              ].map((preset) => (
                <Button
                  key={preset.value}
                  variant={lowAlerts.draft === preset.value ? 'default' : 'secondary'}
                  size="sm"
                  onPress={() => lowAlerts.setDraft(preset.value)}
                >
                  <Text>{preset.label}</Text>
                </Button>
              ))}
            </View>
            <View className="flex-row gap-3">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={lowAlerts.isPending}
                onPress={lowAlerts.backToList}
              >
                <Text>Back</Text>
              </Button>
              <Button
                className="flex-1"
                loading={lowAlerts.isPending}
                onPress={() => void lowAlerts.save()}
              >
                <Text>Save</Text>
              </Button>
            </View>
          </View>
        ) : (
          <View className="gap-4">
            <View className="gap-1">
              <Text role="heading" className="text-lg font-semibold tracking-tight">
                Low balance alerts
              </Text>
              <Text className="text-muted-foreground text-sm">
                Pick an account to set or turn off its Home alert threshold.
              </Text>
            </View>
            <ScrollView className="max-h-80" nestedScrollEnabled contentContainerClassName="gap-2">
              {lowAlerts.accounts.map((account) => (
                <ListRow
                  key={account.id}
                  title={account.name}
                  subtitle={
                    account.lowBalanceThresholdBase > 0n
                      ? `Below ${formatMoney(account.lowBalanceThresholdBase, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
                      : 'Off'
                  }
                  leading={<AccountMark icon={account.icon} color={account.color} />}
                  trailing={
                    <Icon name="chevron-right" size={16} className="text-muted-foreground" />
                  }
                  onPress={() => lowAlerts.selectAccount(account.id)}
                />
              ))}
            </ScrollView>
          </View>
        )}
      </BottomSheet>

      {/* Appearance picker */}
      <BottomSheet open={themeOpen} onClose={() => setThemeOpen(false)} label="Appearance">
        <View className="gap-4">
          <Text role="heading" className="text-lg font-semibold tracking-tight">
            Appearance
          </Text>
          <View role="radiogroup" className="gap-2.5">
            {THEMES.map((option) => (
              <Choice
                key={option}
                selected={prefs.theme === option}
                onPress={() => {
                  prefs.setTheme(option)
                  setThemeOpen(false)
                }}
                {...THEME_LABELS[option]}
              />
            ))}
          </View>
        </View>
      </BottomSheet>

      {/* Display currency picker */}
      <BottomSheet
        open={currencyOpen}
        onClose={() => setCurrencyOpen(false)}
        label="Display currency"
      >
        <View className="gap-4">
          <View className="gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              Display currency
            </Text>
            <Text className="text-muted-foreground text-sm">
              Totals are always kept in BDT. Pick how you&apos;d like to view them.
            </Text>
          </View>
          <View role="radiogroup" className="gap-2.5">
            {DISPLAY_CURRENCIES.map((code) => (
              <Choice
                key={code}
                selected={prefs.displayCurrency === code}
                onPress={() => {
                  prefs.setDisplayCurrency(code)
                  setCurrencyOpen(false)
                }}
                {...CURRENCY_LABELS[code]}
              />
            ))}
          </View>
        </View>
      </BottomSheet>

      {/* Export CSV sheet */}
      <BottomSheet
        open={exportOpen}
        onClose={() => {
          if (!csvExport.isPending) setExportOpen(false)
        }}
        label="Export transactions (CSV)"
      >
        <View className="gap-4">
          <View className="gap-1">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              Export transactions
            </Text>
            <Text className="text-muted-foreground text-sm">
              Includes date, time (Dhaka), account, amounts in original currency &amp; BDT,
              category, note and tags.
            </Text>
          </View>

          <View role="radiogroup" className="gap-2">
            {EXPORT_RANGES.map((range) => (
              <Choice
                key={range}
                selected={exportRange === range}
                onPress={() => setExportRange(range)}
                {...EXPORT_RANGE_LABELS[range]}
              />
            ))}
          </View>

          <View className="bg-secondary/60 border-border flex-row items-center gap-3 rounded-lg border p-3.5">
            <View className="flex-1 gap-0.5">
              <Text className="text-sm font-medium">
                Include transfers, adjustments &amp; loans
              </Text>
              <Text className="text-muted-foreground text-xs">
                Turn off to export only expenses, fees and income
              </Text>
            </View>
            <Switch
              checked={includeOtherKinds}
              onCheckedChange={setIncludeOtherKinds}
              aria-label="Include transfers, adjustments and loans"
            />
          </View>

          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={csvExport.isPending}
              onPress={() => setExportOpen(false)}
            >
              <Text>Cancel</Text>
            </Button>
            <Button className="flex-1" loading={csvExport.isPending} onPress={handleExport}>
              <Text>Export CSV</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>

      {/* Reset all data confirmation */}
      <BottomSheet
        open={confirmOpen}
        onClose={() => {
          if (!isResetting) setConfirmOpen(false)
        }}
        label="Reset all data"
      >
        <View className="gap-5">
          <View className="items-center gap-2">
            <View className="bg-destructive/10 h-12 w-12 items-center justify-center rounded-md">
              <Icon name="alert-circle" size={22} className="text-destructive" />
            </View>
            <Text role="heading" className="text-center text-xl font-semibold tracking-tight">
              Reset all data?
            </Text>
            <Text className="text-muted-foreground text-center text-sm leading-5">
              This permanently deletes all your transactions, accounts, budgets, loans, contacts,
              tags and custom categories, then restores the default categories. Your login and
              profile stay intact. This cannot be undone.
            </Text>
          </View>

          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={isResetting}
              onPress={() => setConfirmOpen(false)}
            >
              <Text>Cancel</Text>
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              loading={isResetting}
              onPress={handleConfirmReset}
            >
              <Text>Reset all</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>
    </Screen>
  )
}
