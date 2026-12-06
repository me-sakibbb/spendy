import {
  ACCOUNT_GROUP_META,
  assetMarket,
  COST_CURRENCIES,
  formatMoney,
  formatRate,
  isStablecoin,
  usdtUnitPrice,
  type AccountType,
  type CostCurrency,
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
  Screen,
  ScreenHeader,
  SearchInput,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useMemo, useState, type ReactNode } from 'react'
import { Controller } from 'react-hook-form'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { FormInput } from '../../components/form-input'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { LoadingBlock } from '../accounts/components'
import { useRates, type Account, type AccountView } from '../accounts/hooks'
import { FormError } from '../auth/components'
import type { TradeEditor } from './form-hooks'
import { useAddHolding, useCryptoPortfolio, type HoldingView } from './hooks'
import type { LiveBinanceCoin } from './markets-hooks'
import { StockBadge, StockPickerSheet } from './stock-components'

/** Curated subtle brand accents for popular coin badges. */
const COIN_COLORS: Record<string, string> = {
  BTC: '#F7931A',
  ETH: '#627EEA',
  USDT: '#26A17B',
  USDC: '#2775CA',
  BNB: '#F0B90B',
  SOL: '#9945FF',
  XRP: '#2563EB',
  TON: '#0098EA',
  DOGE: '#C2A633',
  ADA: '#0033AD',
  LTC: '#64748B',
  TRX: '#EF0027',
}

/** Crisp ticker circle for crypto assets (F33). */
export function CoinBadge({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' | 'lg' }) {
  const accent = COIN_COLORS[code] ?? '#3DDC97'
  const dims =
    size === 'sm'
      ? 'h-8 w-8 rounded-full'
      : size === 'lg'
        ? 'h-13 w-13 rounded-xl'
        : 'h-11 w-11 rounded-md'
  const textClass = size === 'sm' ? 'text-[10px]' : size === 'lg' ? 'text-sm' : 'text-xs'

  return (
    <View
      className={cn('items-center justify-center', dims)}
      style={{ backgroundColor: `${accent}22` }}
    >
      <Text className={cn('font-bold tracking-tight', textClass)} style={{ color: accent }}>
        {code.slice(0, 4)}
      </Text>
    </View>
  )
}

/** Compact P&L pill with trend icon and tabular figures (F34). */
export function PnlBadge({
  label,
  tone,
  onHero = false,
}: {
  label: string
  tone: 'income' | 'expense' | 'neutral'
  onHero?: boolean
}) {
  const bg =
    tone === 'income'
      ? 'bg-primary/15'
      : tone === 'expense'
        ? 'bg-expense/15'
        : onHero
          ? 'bg-hero-border/60'
          : 'bg-secondary'
  const textColor =
    tone === 'income'
      ? onHero
        ? 'text-primary'
        : 'text-income'
      : tone === 'expense'
        ? 'text-expense'
        : onHero
          ? 'text-hero-muted'
          : 'text-muted-foreground'

  return (
    <View className={cn('flex-row items-center gap-1 self-start rounded-full px-2.5 py-1', bg)}>
      {tone !== 'neutral' ? (
        <Icon
          name={tone === 'expense' ? 'trending-down' : 'trending-up'}
          size={12}
          className={textColor}
        />
      ) : null}
      <Text className={cn('text-xs font-semibold tabular-nums', textColor)}>{label}</Text>
    </View>
  )
}

function MetricRow({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: string
  valueClassName?: string
}) {
  return (
    <View className="flex-row items-center justify-between gap-4">
      <Text className="text-muted-foreground text-sm">{label}</Text>
      <Text className={cn('text-sm font-semibold tabular-nums', valueClassName)}>{value}</Text>
    </View>
  )
}

/** Searchable live Binance coin picker bottom sheet (F33, F36). */
export function CoinPickerSheet({
  open,
  title = 'Choose coin',
  coins,
  loading = false,
  selectedCode,
  balances,
  onPick,
  onClose,
}: {
  open: boolean
  title?: string
  coins: LiveBinanceCoin[]
  loading?: boolean
  selectedCode: string
  balances?: ReadonlyMap<string, string>
  onPick: (code: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const haptics = useHaptics()
  const rates = useRates().data

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const upper = query.trim().toUpperCase()
    const base = q
      ? coins.filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      : coins
    const sorted = [...base].sort((a, b) => {
      if (q) {
        const aExact = a.code === upper ? 0 : a.code.startsWith(upper) ? 1 : 2
        const bExact = b.code === upper ? 0 : b.code.startsWith(upper) ? 1 : 2
        if (aExact !== bExact) return aExact - bExact
      }
      if (balances) {
        const aHeld = balances.has(a.code) ? 1 : 0
        const bHeld = balances.has(b.code) ? 1 : 0
        if (aHeld !== bHeld) return bHeld - aHeld
      }
      return 0
    })
    return sorted.slice(0, 80)
  }, [coins, query, balances])

  return (
    <BottomSheet open={open} onClose={onClose} label={title}>
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          {title}
        </Text>
        <SearchInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search any Binance coin (BTC, SOL, PEPE...)"
        />
        <ScrollView
          className="max-h-80"
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-2"
        >
          {loading && filtered.length === 0 ? (
            <View className="items-center py-8">
              <ActivityIndicator className="text-primary" />
            </View>
          ) : (
            <>
              {filtered.map((coin) => {
                const active = coin.code === selectedCode
                const liveUsdt = coin.priceUsdt || (rates ? usdtUnitPrice(coin.code, rates) : null)
                const bal = balances?.get(coin.code)
                return (
                  <PressableScale
                    key={coin.code}
                    onPress={() => {
                      haptics.tap()
                      onPick(coin.code)
                      setQuery('')
                      onClose()
                    }}
                    className={cn(
                      'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                      active && 'border-primary border',
                    )}
                  >
                    <CoinBadge code={coin.code} size="sm" />
                    <View className="min-w-0 flex-1">
                      <Text className="font-semibold" numberOfLines={1}>
                        {coin.code}{' '}
                        {coin.name !== coin.code ? (
                          <Text className="text-muted-foreground font-normal">· {coin.name}</Text>
                        ) : null}
                      </Text>
                      {bal ? (
                        <Text className="text-muted-foreground text-xs tabular-nums">
                          Balance: {bal}
                        </Text>
                      ) : null}
                    </View>
                    <View className="items-end gap-0.5">
                      {liveUsdt ? (
                        <Text className="text-muted-foreground text-xs font-medium tabular-nums">
                          ${formatRate(liveUsdt, 2)}
                        </Text>
                      ) : null}
                      {active ? <Icon name="check" size={16} className="text-link" /> : null}
                    </View>
                  </PressableScale>
                )
              })}
              {filtered.length === 0 ? (
                <Text className="text-muted-foreground py-6 text-center text-sm">
                  No Binance coins match "{query}".
                </Text>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
    </BottomSheet>
  )
}

/** Bottom sheet to add an existing crypto holding with optional average buy price (F33, F34). */
export function AddHoldingSheet({
  open,
  account,
  onClose,
}: {
  open: boolean
  account: Account
  onClose: () => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const haptics = useHaptics()
  const editor = useAddHolding(account, onClose)

  const costOptions: { value: CostCurrency; label: string }[] = COST_CURRENCIES.map((c) => ({
    value: c,
    label: c === 'USDT' ? 'Buy price in USDT' : 'Buy price in BDT',
  }))

  return (
    <>
      <BottomSheet open={open && !pickerOpen} onClose={onClose} label="Add crypto holding">
        <View className="gap-5">
          <View className="gap-1">
            <Text role="heading" className="text-xl font-semibold tracking-tight">
              Add existing holding
            </Text>
            <Text className="text-muted-foreground text-sm">
              Record coins you already own in {account.name} with your average buy price for
              P&amp;L.
            </Text>
          </View>

          <Field label="Coin">
            <PressableScale
              onPress={() => {
                haptics.tap()
                setPickerOpen(true)
              }}
              className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
            >
              <CoinBadge code={editor.selectedCode} size="sm" />
              <View className="min-w-0 flex-1">
                <Text className="font-semibold">
                  {editor.selectedCode}
                  {editor.selectedName && editor.selectedName !== editor.selectedCode ? (
                    <Text className="text-muted-foreground font-normal">
                      {' '}
                      · {editor.selectedName}
                    </Text>
                  ) : null}
                </Text>
                {editor.existingBalanceLabel ? (
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    Currently holding {editor.existingBalanceLabel} (this adds to it)
                  </Text>
                ) : null}
              </View>
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </PressableScale>
          </Field>

          <FormInput
            control={editor.form.control}
            name="quantity"
            label={`Quantity (${editor.selectedCode})`}
            placeholder="0.05"
            keyboardType="decimal-pad"
            inputMode="decimal"
            className="tabular-nums"
          />

          <View className="gap-2.5">
            <Controller
              control={editor.form.control}
              name="costCurrency"
              render={({ field }) => (
                <SegmentedControl<CostCurrency>
                  label="Cost currency"
                  options={costOptions}
                  value={field.value}
                  onChange={(next) => {
                    haptics.tap()
                    field.onChange(next)
                    editor.form.setValue('avgBuyPrice', '')
                  }}
                />
              )}
            />
            <FormInput
              control={editor.form.control}
              name="avgBuyPrice"
              label={`Average buy price per 1 ${editor.selectedCode} (optional)`}
              hint={
                editor.livePriceLabel
                  ? `Leave blank to use live price (${editor.livePriceLabel}).`
                  : 'Leave blank to use the live market price.'
              }
              placeholder={editor.livePriceLabel?.replace(/^[৳$]/, '') ?? '0'}
              keyboardType="decimal-pad"
              inputMode="decimal"
              className="tabular-nums"
            />
            {editor.livePriceLabel ? (
              <View className="flex-row">
                <Chip
                  label={`Use live (${editor.livePriceLabel})`}
                  onPress={editor.fillLivePrice}
                />
              </View>
            ) : null}
          </View>

          <FormInput
            control={editor.form.control}
            name="note"
            label="Note (optional)"
            placeholder="e.g. Bought earlier on Binance"
          />

          <FormError message={editor.error} />

          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>Add holding</Text>
          </Button>
        </View>
      </BottomSheet>

      <CoinPickerSheet
        open={pickerOpen}
        title="Pick a Binance coin"
        coins={editor.binanceCoins}
        loading={editor.binancePending}
        selectedCode={editor.selectedCode}
        onPick={(code) => editor.form.setValue('asset', code, { shouldValidate: true })}
        onClose={() => setPickerOpen(false)}
      />
    </>
  )
}

/** Detailed per-coin breakdown sheet (F33, F34) with Convert and Reconcile actions. */
export function CoinDetailSheet({
  holding,
  accountId,
  archived,
  onClose,
}: {
  holding: HoldingView | null
  accountId: string
  archived: boolean
  onClose: () => void
}) {
  const router = useAppRouter()

  return (
    <BottomSheet open={holding !== null} onClose={onClose} label="Coin holding details">
      {holding ? (
        <View className="gap-5">
          <View className="items-center gap-2">
            <CoinBadge code={holding.asset} size="lg" />
            <Text className="text-muted-foreground text-sm">
              {holding.name} ({holding.asset})
            </Text>
            <Text
              role="heading"
              className="text-3xl font-bold tabular-nums leading-tight"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {holding.valueLabel}
            </Text>
            <Text className="text-muted-foreground text-sm tabular-nums">
              {holding.quantityLabel}
            </Text>
            {holding.unrealizedPnlLabel ? (
              <PnlBadge
                label={`${holding.unrealizedPnlLabel}${holding.unrealizedPnlPct ? ` (${holding.unrealizedPnlPct})` : ''}`}
                tone={holding.pnlTone}
              />
            ) : null}
          </View>

          <View className="bg-secondary gap-3 rounded-lg p-4">
            {holding.livePriceUsdtLabel ? (
              <MetricRow
                label="Live price"
                value={
                  holding.livePriceBaseLabel
                    ? `${holding.livePriceUsdtLabel} · ${holding.livePriceBaseLabel}`
                    : holding.livePriceUsdtLabel
                }
              />
            ) : null}
            {holding.avgCostUsdtLabel || holding.avgCostBaseLabel ? (
              <MetricRow
                label="Avg buy price"
                value={[holding.avgCostUsdtLabel, holding.avgCostBaseLabel]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ) : null}
            {!isStablecoin(holding.asset) ? (
              <MetricRow label="Cost basis" value={holding.costBasisLabel} />
            ) : null}
            {holding.unrealizedPnlLabel ? (
              <MetricRow
                label="Unrealized P&L"
                value={`${holding.unrealizedPnlLabel}${holding.unrealizedPnlPct ? ` (${holding.unrealizedPnlPct})` : ''}`}
                valueClassName={
                  holding.pnlTone === 'income'
                    ? 'text-income'
                    : holding.pnlTone === 'expense'
                      ? 'text-expense'
                      : undefined
                }
              />
            ) : null}
            {holding.realizedPnlLabel ? (
              <MetricRow
                label="Realized P&L"
                value={holding.realizedPnlLabel}
                valueClassName={
                  holding.realizedTone === 'income'
                    ? 'text-income'
                    : holding.realizedTone === 'expense'
                      ? 'text-expense'
                      : undefined
                }
              />
            ) : null}
          </View>

          {!archived ? (
            <View className="flex-row gap-3">
              <Button
                variant="secondary"
                className="flex-1 gap-2"
                onPress={() => {
                  const code = holding.asset
                  onClose()
                  router.push(ROUTES.accountReconcile(accountId, code))
                }}
              >
                <Icon name="scale" size={18} className="text-secondary-foreground" />
                <Text>Reconcile</Text>
              </Button>
              <Button
                className="flex-1 gap-2"
                onPress={() => {
                  const code = holding.asset
                  onClose()
                  router.push(ROUTES.cryptoConvertWith({ accountId, fromAsset: code }))
                }}
              >
                <Icon name="arrow-left-right" size={18} className="text-primary-foreground" />
                <Text>Convert</Text>
              </Button>
            </View>
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  )
}

/**
 * Full crypto exchange portfolio view inside AccountDetailScreen (F33, F34, F36).
 */
export function CryptoPortfolioSection({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const haptics = useHaptics()
  const portfolio = useCryptoPortfolio(account)
  const [selectedCoin, setSelectedCoin] = useState<HoldingView | null>(null)
  const [addHoldingOpen, setAddHoldingOpen] = useState(false)

  return (
    <>
      {/* Midnight Hero Portfolio Card */}
      <View className="bg-hero border-hero-border gap-4 rounded-xl border p-5">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row items-center gap-3">
            <AccountMark icon={account.icon} color={account.color} className="h-11 w-11" />
            <View>
              <Text className="text-hero-foreground text-base font-semibold">{account.name}</Text>
              <Text className="text-hero-muted text-xs">
                {account.typeLabel}
                {account.archived ? ' · Archived' : ''}
                {!account.includeInNetWorth ? ' · Not in net worth' : ''}
              </Text>
            </View>
          </View>
          <View className="bg-primary/15 flex-row items-center gap-1.5 rounded-full px-2.5 py-1">
            <View className="bg-primary h-1.5 w-1.5 rounded-full" />
            <Text className="text-primary text-[11px] font-semibold">
              {portfolio.freshnessLabel}
            </Text>
          </View>
        </View>

        <View className="gap-1.5">
          <Text
            className="text-hero-foreground text-[40px] font-bold tabular-nums leading-tight"
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {portfolio.totalValueLabel}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            {portfolio.totalUsdtLabel ? (
              <Text className="text-hero-muted text-sm tabular-nums">
                {portfolio.totalUsdtLabel}
              </Text>
            ) : null}
            {portfolio.hasCostBasis ? (
              <PnlBadge
                onHero
                tone={portfolio.unrealizedTone}
                label={`${portfolio.unrealizedPnlLabel}${portfolio.unrealizedPnlPct ? ` (${portfolio.unrealizedPnlPct})` : ''}`}
              />
            ) : null}
          </View>
        </View>

        {portfolio.hasCostBasis || portfolio.hasRealizedPnl ? (
          <View className="border-hero-border flex-row gap-3 border-t pt-3.5">
            <View className="flex-1 gap-0.5">
              <Text className="text-hero-muted text-xs">Cost basis</Text>
              <Text
                className="text-hero-foreground text-sm font-semibold tabular-nums"
                numberOfLines={1}
              >
                {portfolio.costBasisLabel}
              </Text>
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="text-hero-muted text-xs">Unrealized</Text>
              <Text
                className={cn(
                  'text-sm font-semibold tabular-nums',
                  portfolio.unrealizedTone === 'income'
                    ? 'text-primary'
                    : portfolio.unrealizedTone === 'expense'
                      ? 'text-expense'
                      : 'text-hero-foreground',
                )}
                numberOfLines={1}
              >
                {portfolio.unrealizedPnlLabel}
              </Text>
            </View>
            <View className="flex-1 items-end gap-0.5">
              <Text className="text-hero-muted text-xs">Realized</Text>
              <Text
                className={cn(
                  'text-sm font-semibold tabular-nums',
                  portfolio.realizedTone === 'income'
                    ? 'text-primary'
                    : portfolio.realizedTone === 'expense'
                      ? 'text-expense'
                      : 'text-hero-foreground',
                )}
                numberOfLines={1}
              >
                {portfolio.realizedPnlLabel}
              </Text>
            </View>
          </View>
        ) : null}

        {portfolio.missingRates.length > 0 ? (
          <Text className="text-hero-muted text-xs">
            Waiting for live price: {portfolio.missingRates.join(', ')}.
          </Text>
        ) : null}
      </View>

      {/* Primary actions */}
      {!account.archived ? (
        <View className="flex-row gap-3">
          <Button
            className="flex-1 gap-2"
            onPress={() => {
              haptics.tap()
              router.push(ROUTES.cryptoConvertWith({ accountId: account.id }))
            }}
          >
            <Icon name="arrow-left-right" size={18} className="text-primary-foreground" />
            <Text>Convert</Text>
          </Button>
          <Button
            variant="secondary"
            className="flex-1 gap-2"
            onPress={() => {
              haptics.tap()
              setAddHoldingOpen(true)
            }}
          >
            <Icon name="plus" size={18} className="text-secondary-foreground" />
            <Text>Add holding</Text>
          </Button>
        </View>
      ) : null}

      {/* Holdings list */}
      <View className="gap-3">
        <View className="flex-row items-center justify-between">
          <Text className="text-base font-semibold tracking-tight">
            Holdings
            {portfolio.activeHoldings.length > 0 ? ` (${portfolio.activeHoldings.length})` : ''}
          </Text>
          <Text className="text-muted-foreground text-xs">Tap a coin for details</Text>
        </View>

        {portfolio.activeHoldings.length === 0 ? (
          <View className="bg-card border-border items-center gap-3 rounded-xl border p-6">
            <View className="bg-secondary h-12 w-12 items-center justify-center rounded-full">
              <Icon name="coins" size={22} className="text-muted-foreground" />
            </View>
            <View className="items-center gap-1">
              <Text className="text-base font-semibold">No coins yet</Text>
              <Text className="text-muted-foreground text-center text-sm">
                Add coins you already own or convert from BDT/USDT to start tracking live value and
                P&amp;L.
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-2.5">
            {portfolio.activeHoldings.map((h) => (
              <PressableScale
                key={h.asset}
                onPress={() => {
                  haptics.tap()
                  setSelectedCoin(h)
                }}
                className="bg-card border-border flex-row items-center gap-3 rounded-xl border px-4 py-3.5"
              >
                <CoinBadge code={h.asset} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-base font-semibold" numberOfLines={1}>
                      {h.asset}
                    </Text>
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {h.name}
                    </Text>
                  </View>
                  <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
                    {h.quantityLabel}
                    {h.livePriceUsdtLabel ? ` · ${h.livePriceUsdtLabel}` : ''}
                  </Text>
                </View>

                <View className="shrink-0 items-end gap-0.5">
                  <Text className="text-base font-semibold tabular-nums" numberOfLines={1}>
                    {h.valueLabel}
                  </Text>
                  {h.unrealizedPnlLabel ? (
                    <Text
                      className={cn(
                        'text-xs font-medium tabular-nums',
                        h.pnlTone === 'income'
                          ? 'text-income'
                          : h.pnlTone === 'expense'
                            ? 'text-expense'
                            : 'text-muted-foreground',
                      )}
                      numberOfLines={1}
                    >
                      {h.unrealizedPnlLabel}
                      {h.unrealizedPnlPct ? ` (${h.unrealizedPnlPct})` : ''}
                    </Text>
                  ) : h.avgCostUsdtLabel ? (
                    <Text className="text-muted-foreground text-xs tabular-nums">
                      Avg {h.avgCostUsdtLabel}
                    </Text>
                  ) : null}
                </View>
              </PressableScale>
            ))}
          </View>
        )}

        {portfolio.zeroHoldings.length > 0 ? (
          <View className="gap-2 pt-1">
            <Text className="text-muted-foreground text-xs font-medium">Closed positions</Text>
            {portfolio.zeroHoldings.map((h) => (
              <PressableScale
                key={h.asset}
                onPress={() => {
                  haptics.tap()
                  setSelectedCoin(h)
                }}
                className="bg-card/70 border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3"
              >
                <View className="flex-row items-center gap-2.5">
                  <CoinBadge code={h.asset} size="sm" />
                  <Text className="text-sm font-medium">{h.asset}</Text>
                </View>
                <Text
                  className={cn(
                    'text-xs font-semibold tabular-nums',
                    h.realizedTone === 'income' ? 'text-income' : 'text-expense',
                  )}
                >
                  Realized {h.realizedPnlLabel}
                </Text>
              </PressableScale>
            ))}
          </View>
        ) : null}
      </View>

      <CoinDetailSheet
        holding={selectedCoin}
        accountId={account.id}
        archived={account.archived}
        onClose={() => setSelectedCoin(null)}
      />
      <AddHoldingSheet
        open={addHoldingOpen}
        account={account}
        onClose={() => setAddHoldingOpen(false)}
      />
    </>
  )
}

/** Account picker bottom sheet for the Convert screen. */
function AccountPickerSheet({
  open,
  title,
  accounts,
  selectedId,
  onPick,
  onClose,
}: {
  open: boolean
  title: string
  accounts: Account[]
  selectedId: string
  onPick: (id: string) => void
  onClose: () => void
}) {
  const haptics = useHaptics()
  return (
    <BottomSheet open={open} onClose={onClose} label={title}>
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          {title}
        </Text>
        <ScrollView className="max-h-80" contentContainerClassName="gap-3">
          {(() => {
            const byType = new Map<AccountType, Account[]>()
            const order: AccountType[] = []
            for (const acc of accounts) {
              const list = byType.get(acc.type) ?? []
              if (list.length === 0) order.push(acc.type)
              list.push(acc)
              byType.set(acc.type, list)
            }
            return order.map((type) => (
              <View key={type} className="gap-2">
                <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  {ACCOUNT_GROUP_META[type].label}
                </Text>
                {byType.get(type)!.map((acc) => {
                  const active = acc.id === selectedId
                  return (
                    <PressableScale
                      key={acc.id}
                      onPress={() => {
                        haptics.tap()
                        onPick(acc.id)
                        onClose()
                      }}
                      className={cn(
                        'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                        active && 'border-primary border',
                      )}
                    >
                      <AccountMark icon={acc.icon} color={acc.color} className="h-9 w-9" />
                      <View className="min-w-0 flex-1">
                        <Text className="font-semibold" numberOfLines={1}>
                          {acc.name}
                        </Text>
                        <Text className="text-muted-foreground text-xs">
                          {acc.typeLabel} · {acc.asset}
                        </Text>
                      </View>
                      {active ? <Icon name="check" size={18} className="text-link" /> : null}
                    </PressableScale>
                  )
                })}
              </View>
            ))
          })()}
        </ScrollView>
      </View>
    </BottomSheet>
  )
}

/**
 * Dual-card crypto conversion / stock buy & sell trade form (F36).
 * Supports Fiat <-> Crypto, Coin <-> Coin, and Fiat <-> US/DSE Stocks.
 */
export function TradeForm({
  title,
  onBack,
  headerAction,
  editor,
}: {
  title: string
  onBack?: () => void
  headerAction?: ReactNode
  editor: TradeEditor
}) {
  const router = useAppRouter()
  const haptics = useHaptics()
  const { errors } = editor.form.formState
  const [accountPicker, setAccountPicker] = useState<'from' | 'to' | null>(null)
  const [coinPicker, setCoinPicker] = useState<'from' | 'to' | null>(null)
  const [stockPicker, setStockPicker] = useState<'from' | 'to' | null>(null)

  const fromBalancesMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const h of editor.fromAccount?.holdings ?? []) {
      if (h.balance > 0n) {
        map.set(h.asset, formatMoney(h.balance, h.asset, h.scale))
      }
    }
    return map
  }, [editor.fromAccount])

  const toBalancesMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const h of editor.toAccount?.holdings ?? []) {
      if (h.balance > 0n) {
        map.set(h.asset, formatMoney(h.balance, h.asset, h.scale))
      }
    }
    return map
  }, [editor.toAccount])

  const stockPickerAccount = stockPicker === 'from' ? editor.fromAccount : editor.toAccount
  const stockPickerCash =
    stockPickerAccount?.type === 'stock_broker'
      ? {
          code: stockPickerAccount.asset,
          balanceLabel: formatMoney(
            stockPickerAccount.balance,
            stockPickerAccount.asset,
            stockPickerAccount.scale,
          ),
        }
      : null

  return (
    <Screen
      className="gap-5"
      footer={
        editor.hasPortfolioAccount ? (
          <View className="gap-3">
            <FormError message={editor.error} />
            <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
              <Text>{editor.isStockMode ? 'Save trade' : 'Save conversion'}</Text>
            </Button>
          </View>
        ) : undefined
      }
    >
      <ScreenHeader title={title} onBack={onBack} action={headerAction} />

      {editor.isLoading ? (
        <LoadingBlock />
      ) : !editor.hasPortfolioAccount ? (
        <View className="bg-card border-border items-center gap-4 rounded-xl border p-6">
          <View className="bg-secondary h-14 w-14 items-center justify-center rounded-full">
            <Icon name="bitcoin" size={26} className="text-link" />
          </View>
          <View className="items-center gap-1">
            <Text className="text-lg font-semibold">Add a Binance or Stocks account first</Text>
            <Text className="text-muted-foreground text-center text-sm">
              Create a Binance or Stocks account on the Money tab to track holdings and log trades.
            </Text>
          </View>
          <Button onPress={() => router.push(ROUTES.accountNew)}>
            <Text>Add account</Text>
          </Button>
        </View>
      ) : (
        <>
          {/* Swap Cards Container */}
          <View className="gap-2">
            {/* FROM CARD */}
            <View className="bg-card border-border gap-3 rounded-xl border p-4">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  You pay / sell
                </Text>
                {editor.availableFromLabel ? (
                  <View className="flex-row items-center gap-2">
                    <Text className="text-muted-foreground text-xs tabular-nums">
                      Bal: {editor.availableFromLabel}
                    </Text>
                    {editor.availableFromBalance > 0n ? (
                      <Pressable
                        role="button"
                        onPress={editor.fillMaxFrom}
                        className="bg-primary/15 rounded-full px-2 py-0.5 active:opacity-75"
                      >
                        <Text className="text-link text-[11px] font-semibold">Max</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>

              <View className="flex-row items-center gap-2">
                <PressableScale
                  onPress={() => {
                    haptics.tap()
                    setAccountPicker('from')
                  }}
                  className="bg-secondary flex-1 flex-row items-center gap-2 rounded-lg px-3 py-2.5"
                >
                  {editor.fromAccount ? (
                    <AccountMark
                      icon={editor.fromAccount.icon}
                      color={editor.fromAccount.color}
                      className="h-6 w-6 rounded-full"
                    />
                  ) : null}
                  <Text className="flex-1 text-sm font-medium" numberOfLines={1}>
                    {editor.fromAccount?.name ?? 'Pick account'}
                  </Text>
                  <Icon name="chevron-down" size={16} className="text-muted-foreground" />
                </PressableScale>

                {editor.fromAccount?.type === 'crypto_exchange' ? (
                  <PressableScale
                    onPress={() => {
                      haptics.tap()
                      setCoinPicker('from')
                    }}
                    className="bg-secondary flex-row items-center gap-2 rounded-lg px-3 py-2"
                  >
                    <CoinBadge code={editor.fromAsset || 'USDT'} size="sm" />
                    <Text className="text-sm font-semibold">{editor.fromAsset || 'Coin'}</Text>
                    <Icon name="chevron-down" size={15} className="text-muted-foreground" />
                  </PressableScale>
                ) : editor.fromAccount?.type === 'stock_broker' ? (
                  <PressableScale
                    onPress={() => {
                      haptics.tap()
                      setStockPicker('from')
                    }}
                    className="bg-secondary flex-row items-center gap-2 rounded-lg px-3 py-2"
                  >
                    {editor.fromAsset && assetMarket(editor.fromAsset) ? (
                      <StockBadge code={editor.fromAsset} size="sm" />
                    ) : null}
                    <Text className="text-sm font-semibold">
                      {editor.fromDisplayAsset || 'Pick stock'}
                    </Text>
                    <Icon name="chevron-down" size={15} className="text-muted-foreground" />
                  </PressableScale>
                ) : (
                  <View className="bg-secondary rounded-lg px-3 py-2.5">
                    <Text className="text-sm font-semibold">{editor.fromDisplayAsset}</Text>
                  </View>
                )}
              </View>

              <Controller
                control={editor.form.control}
                name="amount"
                render={({ field }) => (
                  <Input
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    placeholder={`0 ${editor.fromDisplayAsset}`}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    className="text-2xl font-bold tabular-nums"
                  />
                )}
              />
              {errors.amount?.message ? (
                <Text role="alert" className="text-destructive text-xs">
                  {errors.amount.message}
                </Text>
              ) : null}
            </View>

            {/* Centered Swap Direction Button */}
            <View className="z-10 -my-4 items-center">
              <PressableScale
                role="button"
                aria-label="Swap direction"
                onPress={editor.swapSides}
                className="bg-primary border-background h-11 w-11 items-center justify-center rounded-full border-4"
              >
                <Icon name="arrow-up-down" size={18} className="text-primary-foreground" />
              </PressableScale>
            </View>

            {/* TO CARD */}
            <View className="bg-card border-border gap-3 rounded-xl border p-4">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  You receive / buy
                </Text>
                {editor.canFillLive ? (
                  <Pressable
                    role="button"
                    onPress={editor.fillLiveReceived}
                    className="bg-primary/15 flex-row items-center gap-1 rounded-full px-2.5 py-1 active:opacity-75"
                  >
                    <Icon name="sparkles" size={12} className="text-link" />
                    <Text className="text-link text-[11px] font-semibold">Use live price</Text>
                  </Pressable>
                ) : null}
              </View>

              <View className="flex-row items-center gap-2">
                <PressableScale
                  onPress={() => {
                    haptics.tap()
                    setAccountPicker('to')
                  }}
                  className="bg-secondary flex-1 flex-row items-center gap-2 rounded-lg px-3 py-2.5"
                >
                  {editor.toAccount ? (
                    <AccountMark
                      icon={editor.toAccount.icon}
                      color={editor.toAccount.color}
                      className="h-6 w-6 rounded-full"
                    />
                  ) : null}
                  <Text className="flex-1 text-sm font-medium" numberOfLines={1}>
                    {editor.toAccount?.name ?? 'Pick account'}
                  </Text>
                  <Icon name="chevron-down" size={16} className="text-muted-foreground" />
                </PressableScale>

                {editor.toAccount?.type === 'crypto_exchange' ? (
                  <PressableScale
                    onPress={() => {
                      haptics.tap()
                      setCoinPicker('to')
                    }}
                    className="bg-secondary flex-row items-center gap-2 rounded-lg px-3 py-2"
                  >
                    <CoinBadge code={editor.toAsset || 'BTC'} size="sm" />
                    <Text className="text-sm font-semibold">{editor.toAsset || 'Coin'}</Text>
                    <Icon name="chevron-down" size={15} className="text-muted-foreground" />
                  </PressableScale>
                ) : editor.toAccount?.type === 'stock_broker' ? (
                  <PressableScale
                    onPress={() => {
                      haptics.tap()
                      setStockPicker('to')
                    }}
                    className="bg-secondary flex-row items-center gap-2 rounded-lg px-3 py-2"
                  >
                    {editor.toAsset && assetMarket(editor.toAsset) ? (
                      <StockBadge code={editor.toAsset} size="sm" />
                    ) : null}
                    <Text className="text-sm font-semibold">
                      {editor.toDisplayAsset || 'Pick stock'}
                    </Text>
                    <Icon name="chevron-down" size={15} className="text-muted-foreground" />
                  </PressableScale>
                ) : (
                  <View className="bg-secondary rounded-lg px-3 py-2.5">
                    <Text className="text-sm font-semibold">{editor.toDisplayAsset}</Text>
                  </View>
                )}
              </View>

              <Controller
                control={editor.form.control}
                name="receivedAmount"
                render={({ field }) => (
                  <Input
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    placeholder={`0 ${editor.toDisplayAsset}`}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    className="text-2xl font-bold tabular-nums"
                  />
                )}
              />
              {errors.receivedAmount?.message || errors.toAsset?.message ? (
                <Text role="alert" className="text-destructive text-xs">
                  {errors.receivedAmount?.message ?? errors.toAsset?.message}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Live Rate & Estimated Realized P&L Summary Strip */}
          {editor.impliedRateLabel || editor.estimatedPnl ? (
            <View className="bg-secondary gap-2.5 rounded-xl p-3.5">
              {editor.impliedRateLabel ? (
                <MetricRow
                  label={editor.isStockMode ? 'Trade price' : 'Conversion rate'}
                  value={editor.impliedRateLabel}
                />
              ) : null}
              {editor.estimatedPnl ? (
                <View className="flex-row items-center justify-between gap-4">
                  <Text className="text-muted-foreground text-sm">Est. realized P&amp;L</Text>
                  <PnlBadge label={editor.estimatedPnl.label} tone={editor.estimatedPnl.tone} />
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Optional Fee */}
          <Field
            label="Trading fee (optional)"
            hint={`Taken from ${editor.fromAccount?.name ?? 'From account'} in ${editor.fromDisplayAsset || 'From asset'} and counted under Fees & Charges.`}
            error={errors.fee?.message}
          >
            <View className="gap-2.5">
              <View className="flex-row gap-2">
                <Chip
                  label="No fee"
                  selected={!editor.feeEnabled}
                  onPress={() => editor.setFeeEnabled(false)}
                />
                <Chip
                  label={`Fee in ${editor.fromDisplayAsset || 'asset'}`}
                  selected={editor.feeEnabled}
                  onPress={() => editor.setFeeEnabled(true)}
                />
              </View>
              {editor.feeEnabled ? (
                <Controller
                  control={editor.form.control}
                  name="fee"
                  render={({ field }) => (
                    <Input
                      value={field.value}
                      onChangeText={field.onChange}
                      onBlur={field.onBlur}
                      placeholder={`0 ${editor.fromDisplayAsset}`}
                      keyboardType="decimal-pad"
                      inputMode="decimal"
                      className="tabular-nums"
                    />
                  )}
                />
              ) : null}
            </View>
          </Field>

          <DateTimeField
            label="Date & time"
            mode="datetime"
            value={editor.occurredAt}
            displayValue={editor.occurredAtLabel}
            onChange={editor.setOccurredAt}
            maximumDate={editor.maxDate}
            error={errors.occurredAt?.message}
          />

          <FormInput
            control={editor.form.control}
            name="note"
            label="Note (optional)"
            placeholder={
              editor.isStockMode
                ? 'e.g. Bought AAPL, sold GP on DSE'
                : 'e.g. Binance spot buy, P2P USDT'
            }
            maxLength={500}
          />

          {editor.canDelete ? (
            <Button variant="ghost" onPress={editor.remove} disabled={editor.isDeleting}>
              <Text className="text-destructive">
                {editor.isStockMode ? 'Delete trade' : 'Delete conversion'}
              </Text>
            </Button>
          ) : null}

          <AccountPickerSheet
            open={accountPicker !== null}
            title={accountPicker === 'from' ? 'From account' : 'To account'}
            accounts={editor.accountOptions}
            selectedId={accountPicker === 'from' ? editor.fromAccountId : editor.toAccountId}
            onPick={(id) =>
              accountPicker === 'from' ? editor.pickFromAccount(id) : editor.pickToAccount(id)
            }
            onClose={() => setAccountPicker(null)}
          />

          <CoinPickerSheet
            open={coinPicker !== null}
            title={coinPicker === 'from' ? 'Sell / spend coin' : 'Receive / buy coin'}
            coins={editor.binanceCoins}
            loading={editor.binancePending}
            selectedCode={coinPicker === 'from' ? editor.fromAsset : editor.toAsset}
            balances={coinPicker === 'from' ? fromBalancesMap : undefined}
            onPick={(code) =>
              coinPicker === 'from' ? editor.pickFromAsset(code) : editor.pickToAsset(code)
            }
            onClose={() => setCoinPicker(null)}
          />

          <StockPickerSheet
            open={stockPicker !== null}
            title={stockPicker === 'from' ? 'Sell stock' : 'Buy stock'}
            defaultMarket={stockPickerAccount?.asset === 'BDT' ? 'DSE' : 'US'}
            selectedCode={stockPicker === 'from' ? editor.fromAsset : editor.toAsset}
            balances={stockPicker === 'from' ? fromBalancesMap : toBalancesMap}
            cashOption={stockPickerCash}
            onPickCash={(code) =>
              stockPicker === 'from' ? editor.pickFromAsset(code) : editor.pickToAsset(code)
            }
            onPick={(quote) =>
              stockPicker === 'from' ? editor.pickFromStock(quote) : editor.pickToStock(quote)
            }
            onClose={() => setStockPicker(null)}
          />
        </>
      )}
    </Screen>
  )
}
