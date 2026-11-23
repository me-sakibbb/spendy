import {
  assetMarket,
  displayAssetCode,
  formatRate,
  STOCK_COST_CURRENCIES,
  type StockCostCurrency,
} from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Button,
  Chip,
  cn,
  Field,
  Icon,
  PressableScale,
  SearchInput,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useMemo, useState } from 'react'
import { Controller } from 'react-hook-form'
import { ActivityIndicator, ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import type { Account, AccountView } from '../accounts/hooks'
import { FormError } from '../auth/components'
import { PnlBadge } from './components'
import { useAddStockHolding, useCryptoPortfolio, type HoldingView } from './hooks'
import { useStockSearch, type LiveStockQuote } from './markets-hooks'

type StockMarketTab = 'US' | 'DSE'

const MARKET_OPTIONS: { value: StockMarketTab; label: string }[] = [
  { value: 'US', label: 'US (NYSE/NASDAQ)' },
  { value: 'DSE', label: 'DSE (BDT)' },
]

/** Crisp ticker badge for US & DSE stocks. */
export function StockBadge({
  code,
  market,
  size = 'md',
}: {
  code: string
  market?: 'US' | 'DSE' | null
  size?: 'sm' | 'md' | 'lg'
}) {
  const ticker = displayAssetCode(code)
  const resolvedMarket = market ?? assetMarket(code)
  const accent = resolvedMarket === 'DSE' ? '#0EA5E9' : '#14B8A6'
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
        {ticker.slice(0, 4)}
      </Text>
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

/**
 * Live searchable stock picker sheet for US (NYSE/NASDAQ/AMEX in USD) and DSE (BDT) stocks.
 * Reads directly from `/api/markets/stocks` with zero database seeding.
 */
export function StockPickerSheet({
  open,
  title = 'Choose stock',
  defaultMarket = 'US',
  selectedCode,
  balances,
  cashOption,
  onPickCash,
  onPick,
  onClose,
}: {
  open: boolean
  title?: string
  defaultMarket?: StockMarketTab
  selectedCode: string
  balances?: ReadonlyMap<string, string>
  /** Optional brokerage cash asset (e.g. USD or BDT) to pick on Trade screens. */
  cashOption?: { code: string; balanceLabel?: string } | null
  onPickCash?: (code: string) => void
  onPick: (quote: LiveStockQuote) => void
  onClose: () => void
}) {
  const [market, setMarket] = useState<StockMarketTab>(defaultMarket)
  const [query, setQuery] = useState('')
  const haptics = useHaptics()
  const search = useStockSearch(market, query, open)

  const stocks = useMemo(() => {
    const list = search.data ?? []
    if (!balances || balances.size === 0) return list
    return [...list].sort((a, b) => {
      const aHeld = balances.has(a.code) ? 1 : 0
      const bHeld = balances.has(b.code) ? 1 : 0
      if (aHeld !== bHeld) return bHeld - aHeld
      return 0
    })
  }, [search.data, balances])

  return (
    <BottomSheet open={open} onClose={onClose} label={title}>
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          {title}
        </Text>

        <SegmentedControl<StockMarketTab>
          label="Stock market"
          options={MARKET_OPTIONS}
          value={market}
          onChange={(next) => {
            haptics.tap()
            setMarket(next)
          }}
        />

        <SearchInput
          value={query}
          onChangeText={setQuery}
          placeholder={
            market === 'DSE' ? 'Search GP, SQURPHARMA, BRACBANK...' : 'Search AAPL, TSLA, VOO...'
          }
        />

        {cashOption && onPickCash ? (
          <PressableScale
            onPress={() => {
              haptics.tap()
              onPickCash(cashOption.code)
              setQuery('')
              onClose()
            }}
            className={cn(
              'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
              selectedCode === cashOption.code && 'border-primary border',
            )}
          >
            <View className="bg-primary/15 h-8 w-8 items-center justify-center rounded-full">
              <Icon name="wallet" size={16} className="text-link" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-semibold">
                {cashOption.code}{' '}
                <Text className="text-muted-foreground font-normal">· Brokerage cash</Text>
              </Text>
              {cashOption.balanceLabel ? (
                <Text className="text-muted-foreground text-xs tabular-nums">
                  Balance: {cashOption.balanceLabel}
                </Text>
              ) : null}
            </View>
            {selectedCode === cashOption.code ? (
              <Icon name="check" size={16} className="text-link" />
            ) : null}
          </PressableScale>
        ) : null}

        <ScrollView
          className="max-h-80"
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-2"
        >
          {search.isPending && stocks.length === 0 ? (
            <View className="items-center py-8">
              <ActivityIndicator className="text-primary" />
            </View>
          ) : search.isError && stocks.length === 0 ? (
            <View className="items-center gap-2 py-6">
              <Text className="text-destructive text-center text-sm">
                Couldn't reach live stock quotes.
              </Text>
              <Button variant="secondary" size="sm" onPress={() => void search.refetch()}>
                <Text>Try again</Text>
              </Button>
            </View>
          ) : (
            <>
              {stocks.map((stock) => {
                const active = stock.code === selectedCode
                const bal = balances?.get(stock.code)
                const priceLabel =
                  stock.currency === 'BDT'
                    ? `৳${formatRate(stock.price, 2)}`
                    : `$${formatRate(stock.price, 2)}`
                return (
                  <PressableScale
                    key={stock.code}
                    onPress={() => {
                      haptics.tap()
                      onPick(stock)
                      setQuery('')
                      onClose()
                    }}
                    className={cn(
                      'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                      active && 'border-primary border',
                    )}
                  >
                    <StockBadge code={stock.code} market={stock.market} size="sm" />
                    <View className="min-w-0 flex-1">
                      <Text className="font-semibold" numberOfLines={1}>
                        {stock.ticker}{' '}
                        <Text className="text-muted-foreground font-normal">· {stock.name}</Text>
                      </Text>
                      <Text className="text-muted-foreground text-xs tabular-nums">
                        {stock.exchange}
                        {bal ? ` · Bal: ${bal}` : ''}
                      </Text>
                    </View>
                    <View className="items-end gap-0.5">
                      <Text className="text-muted-foreground text-xs font-medium tabular-nums">
                        {priceLabel}
                      </Text>
                      {active ? <Icon name="check" size={16} className="text-link" /> : null}
                    </View>
                  </PressableScale>
                )
              })}
              {stocks.length === 0 ? (
                <Text className="text-muted-foreground py-6 text-center text-sm">
                  No {market === 'DSE' ? 'DSE' : 'US'} stocks match "{query}".
                </Text>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
    </BottomSheet>
  )
}

/** Bottom sheet to add an existing US or DSE stock holding with optional average buy price. */
export function AddStockHoldingSheet({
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
  const editor = useAddStockHolding(account, onClose)

  const costOptions: { value: StockCostCurrency; label: string }[] = STOCK_COST_CURRENCIES.map(
    (c) => ({
      value: c,
      label: c === 'USD' ? 'Buy price in USD' : 'Buy price in BDT',
    }),
  )

  return (
    <>
      <BottomSheet open={open && !pickerOpen} onClose={onClose} label="Add stock holding">
        <View className="gap-5">
          <View className="gap-1">
            <Text role="heading" className="text-xl font-semibold tracking-tight">
              Add existing stock
            </Text>
            <Text className="text-muted-foreground text-sm">
              Record US or DSE shares you already own in {account.name} with your average buy price
              for P&amp;L.
            </Text>
          </View>

          <Field label="Stock" error={editor.form.formState.errors.asset?.message}>
            <PressableScale
              onPress={() => {
                haptics.tap()
                setPickerOpen(true)
              }}
              className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
            >
              {editor.selectedCode ? (
                <StockBadge code={editor.selectedCode} market={editor.selectedMarket} size="sm" />
              ) : (
                <View className="bg-primary/15 h-8 w-8 items-center justify-center rounded-full">
                  <Icon name="search" size={15} className="text-link" />
                </View>
              )}
              <View className="min-w-0 flex-1">
                <Text className="font-semibold" numberOfLines={1}>
                  {editor.selectedDisplayCode || 'Pick a US or DSE stock'}
                  {editor.selectedName ? (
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
                ) : editor.selectedExchange ? (
                  <Text className="text-muted-foreground text-xs">{editor.selectedExchange}</Text>
                ) : null}
              </View>
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </PressableScale>
          </Field>

          <FormInput
            control={editor.form.control}
            name="quantity"
            label={`Shares (${editor.selectedDisplayCode || 'qty'})`}
            placeholder={editor.selectedMarket === 'DSE' ? '100' : '2.5'}
            keyboardType="decimal-pad"
            inputMode="decimal"
            className="tabular-nums"
          />

          <View className="gap-2.5">
            {editor.selectedMarket !== 'DSE' ? (
              <Controller
                control={editor.form.control}
                name="costCurrency"
                render={({ field }) => (
                  <SegmentedControl<StockCostCurrency>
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
            ) : null}
            <FormInput
              control={editor.form.control}
              name="avgBuyPrice"
              label={`Average buy price per share${editor.selectedMarket === 'DSE' ? ' (BDT)' : ''} (optional)`}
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
            placeholder="e.g. Bought on IBKR / DSE BO account"
          />

          <FormError message={editor.error} />

          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>Add stock</Text>
          </Button>
        </View>
      </BottomSheet>

      <StockPickerSheet
        open={pickerOpen}
        title="Pick a stock"
        defaultMarket={account.asset === 'BDT' ? 'DSE' : 'US'}
        selectedCode={editor.selectedCode}
        onPick={editor.pickStock}
        onClose={() => setPickerOpen(false)}
      />
    </>
  )
}

/** Detailed per-stock breakdown sheet with Reconcile and Buy / Sell actions. */
export function StockDetailSheet({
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
    <BottomSheet open={holding !== null} onClose={onClose} label="Stock holding details">
      {holding ? (
        <View className="gap-5">
          <View className="items-center gap-2">
            <StockBadge code={holding.asset} market={holding.market} size="lg" />
            <Text className="text-muted-foreground text-sm">
              {holding.name} ({holding.displayCode}
              {holding.market ? ` · ${holding.market}` : ''})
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
            {holding.livePriceQuoteLabel ? (
              <MetricRow
                label="Live price"
                value={
                  holding.livePriceBaseLabel
                    ? `${holding.livePriceQuoteLabel} · ${holding.livePriceBaseLabel}`
                    : holding.livePriceQuoteLabel
                }
              />
            ) : null}
            {holding.avgCostQuoteLabel || holding.avgCostBaseLabel ? (
              <MetricRow
                label="Avg buy price"
                value={
                  holding.market === 'DSE'
                    ? (holding.avgCostBaseLabel ?? holding.avgCostQuoteLabel ?? '')
                    : [holding.avgCostQuoteLabel, holding.avgCostBaseLabel]
                        .filter(Boolean)
                        .join(' · ')
                }
              />
            ) : null}
            <MetricRow label="Cost basis" value={holding.costBasisLabel} />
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
                <Text>Buy / Sell</Text>
              </Button>
            </View>
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  )
}

/**
 * Full US & DSE stock brokerage portfolio view inside AccountDetailScreen.
 */
export function StockPortfolioSection({ account }: { account: AccountView }) {
  const router = useAppRouter()
  const haptics = useHaptics()
  const portfolio = useCryptoPortfolio(account)
  const [selectedStock, setSelectedStock] = useState<HoldingView | null>(null)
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
                {account.typeLabel} · US &amp; DSE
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

      {/* Uninvested cash row when present */}
      {portfolio.cashLabel ? (
        <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3">
          <View className="flex-row items-center gap-2.5">
            <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
              <Icon name="wallet" size={18} className="text-foreground" />
            </View>
            <View>
              <Text className="text-sm font-semibold">Cash balance</Text>
              <Text className="text-muted-foreground text-xs tabular-nums">
                {portfolio.cashLabel}
              </Text>
            </View>
          </View>
          {!account.archived ? (
            <Button
              variant="secondary"
              size="sm"
              onPress={() => router.push(ROUTES.accountReconcile(account.id))}
            >
              <Text>Reconcile</Text>
            </Button>
          ) : null}
        </View>
      ) : null}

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
            <Text>Buy / Sell</Text>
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
          <Text className="text-muted-foreground text-xs">Tap a stock for details</Text>
        </View>

        {portfolio.activeHoldings.length === 0 ? (
          <View className="bg-card border-border items-center gap-3 rounded-xl border p-6">
            <View className="bg-secondary h-12 w-12 items-center justify-center rounded-full">
              <Icon name="trending-up" size={22} className="text-muted-foreground" />
            </View>
            <View className="items-center gap-1">
              <Text className="text-base font-semibold">No stocks yet</Text>
              <Text className="text-muted-foreground text-center text-sm">
                Add US (NYSE/NASDAQ) or DSE stocks you already own, or log a Buy / Sell trade to
                track live value and P&amp;L.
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
                  setSelectedStock(h)
                }}
                className="bg-card border-border flex-row items-center gap-3 rounded-xl border px-4 py-3.5"
              >
                <StockBadge code={h.asset} market={h.market} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-base font-semibold" numberOfLines={1}>
                      {h.displayCode}
                    </Text>
                    {h.market ? (
                      <View className="bg-secondary rounded px-1.5 py-0.5">
                        <Text className="text-muted-foreground text-[10px] font-semibold">
                          {h.market}
                        </Text>
                      </View>
                    ) : null}
                    <Text className="text-muted-foreground flex-1 text-xs" numberOfLines={1}>
                      {h.name}
                    </Text>
                  </View>
                  <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
                    {h.quantityLabel}
                    {h.livePriceQuoteLabel ? ` · ${h.livePriceQuoteLabel}` : ''}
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
                  ) : h.avgCostQuoteLabel ? (
                    <Text className="text-muted-foreground text-xs tabular-nums">
                      Avg {h.avgCostQuoteLabel}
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
                  setSelectedStock(h)
                }}
                className="bg-card/70 border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3"
              >
                <View className="flex-row items-center gap-2.5">
                  <StockBadge code={h.asset} market={h.market} size="sm" />
                  <Text className="text-sm font-medium">{h.displayCode}</Text>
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

      <StockDetailSheet
        holding={selectedStock}
        accountId={account.id}
        archived={account.archived}
        onClose={() => setSelectedStock(null)}
      />
      <AddStockHoldingSheet
        open={addHoldingOpen}
        account={account}
        onClose={() => setAddHoldingOpen(false)}
      />
    </>
  )
}
