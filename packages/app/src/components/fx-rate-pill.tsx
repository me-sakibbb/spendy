import {
  BASE_CURRENCY,
  FIAT_CURRENCIES,
  formatMoney,
  formatRate,
  isValidPositiveRate,
  toBaseAmount,
} from '@spendy/core'
import { Button, cn, Icon, Input, Text } from '@spendy/ui'
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'

export type FxRateOverride = {
  /** True when the selected currency is not BDT. */
  isForeign: boolean
  asset: string
  /** Effective BDT per 1 unit rate (custom if set, else saved, else live). */
  effectiveRate: string | null
  liveRate: string | null
  /** True when the user explicitly entered a custom override. */
  isCustom: boolean
  /** True when editing an existing entry that carries its original historical rate. */
  isSavedHistorical: boolean
  /** What should be sent to the RPC (`null` lets the server use the latest live rate). */
  rateForSubmit: string | null
  isEditing: boolean
  draft: string
  error: string | null
  hasInvalidDraft: boolean
  openEditor: () => void
  closeEditor: () => void
  setDraft: (value: string) => void
  applyDraft: () => void
  validateDraft: () => boolean
  resetToLive: () => void
}

/**
 * Shared state for manual FX rate override per entry (F35).
 * On edits, keeps `initialRate` untouched unless the user edits it or resets to live.
 */
export function useFxRateOverride({
  asset,
  liveRate,
  initialRate = null,
}: {
  asset: string
  liveRate: string | null
  initialRate?: string | null
}): FxRateOverride {
  const isForeign = asset !== BASE_CURRENCY
  const [mode, setMode] = useState<'default' | 'custom' | 'live'>('default')
  const [customRate, setCustomRate] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const prevAssetRef = useRef(asset)

  // Reset custom override only when switching from one non-empty asset to a different one.
  useEffect(() => {
    if (prevAssetRef.current && prevAssetRef.current !== asset) {
      setMode('default')
      setCustomRate(null)
      setIsEditing(false)
      setError(null)
    }
    prevAssetRef.current = asset
  }, [asset])

  const trimmedDraft = draft.trim().replaceAll(',', '')
  const draftCleared = isForeign && isEditing && trimmedDraft === ''
  const draftValid =
    isForeign && isEditing && trimmedDraft !== '' && isValidPositiveRate(trimmedDraft)
  const hasInvalidDraft =
    isForeign && isEditing && trimmedDraft !== '' && !isValidPositiveRate(trimmedDraft)

  const hasSavedInitial = Boolean(isForeign && initialRate && mode === 'default')
  const isCustom =
    isForeign && (draftValid || (mode === 'custom' && customRate !== null && !draftCleared))
  const effectiveRate = !isForeign
    ? null
    : draftValid
      ? trimmedDraft
      : draftCleared
        ? liveRate
        : mode === 'custom' && customRate !== null
          ? customRate
          : hasSavedInitial
            ? initialRate
            : liveRate

  const rateForSubmit = !isForeign
    ? null
    : draftValid
      ? trimmedDraft
      : draftCleared
        ? null
        : mode === 'custom' && customRate !== null
          ? customRate
          : hasSavedInitial
            ? initialRate
            : null

  const openEditor = () => {
    setDraft(effectiveRate ? formatRate(effectiveRate, 4) : '')
    setError(null)
    setIsEditing(true)
  }

  const closeEditor = () => {
    setError(null)
    setIsEditing(false)
  }

  const applyDraft = () => {
    if (!trimmedDraft) {
      setMode('live')
      setCustomRate(null)
      setError(null)
      setIsEditing(false)
      return
    }
    if (!isValidPositiveRate(trimmedDraft)) {
      setError('Enter a valid positive rate like 122.45')
      return
    }
    setCustomRate(trimmedDraft)
    setMode('custom')
    setError(null)
    setIsEditing(false)
  }

  const validateDraft = () => {
    if (!isForeign || !isEditing) return true
    if (hasInvalidDraft) {
      setError('Enter a valid positive rate like 122.45')
      return false
    }
    applyDraft()
    return true
  }

  const resetToLive = () => {
    setMode('live')
    setCustomRate(null)
    setError(null)
    setIsEditing(false)
  }

  return {
    isForeign,
    asset,
    effectiveRate,
    liveRate,
    isCustom,
    isSavedHistorical: hasSavedInitial,
    rateForSubmit,
    isEditing,
    draft,
    error,
    hasInvalidDraft,
    openEditor,
    closeEditor,
    setDraft: (v) => {
      setDraft(v)
      if (error) setError(null)
    },
    applyDraft,
    validateDraft,
    resetToLive,
  }
}

/**
 * Compact tappable FX rate pill for non-BDT forms (F35):
 * displays `1 USD = ৳122.45 · Live` (or `Custom`) + live BDT equivalent, expanding inline to edit.
 */
export function FxRatePill({
  fx,
  amountMinor,
  scale,
  labelPrefix,
}: {
  fx: FxRateOverride
  /** Optional minor units of `fx.asset` to preview the BDT equivalent live. */
  amountMinor?: bigint | null
  scale?: number
  /** Optional prefix when a form has multiple foreign legs (e.g. "From" / "To"). */
  labelPrefix?: string
}) {
  if (!fx.isForeign) return null

  const previewBase =
    amountMinor && amountMinor > 0n && scale !== undefined && fx.effectiveRate
      ? toBaseAmount(amountMinor, scale, fx.effectiveRate)
      : null
  const previewLabel =
    previewBase !== null
      ? `≈ ${formatMoney(previewBase, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
      : null

  const statusText = fx.isCustom ? 'Custom' : fx.isSavedHistorical ? 'Saved' : 'Live'

  if (!fx.isEditing) {
    return (
      <View className="items-center gap-1.5">
        <View className="flex-row flex-wrap items-center justify-center gap-2">
          <Pressable
            role="button"
            aria-label={`Edit ${fx.asset} to BDT exchange rate`}
            onPress={fx.openEditor}
            className={cn(
              'min-h-9 flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 active:opacity-80',
              fx.isCustom ? 'bg-primary/15 border-primary/40' : 'bg-secondary border-border',
            )}
          >
            {labelPrefix ? (
              <Text className="text-muted-foreground text-xs font-medium">{labelPrefix}:</Text>
            ) : null}
            <Text
              className={cn(
                'text-xs font-medium tabular-nums',
                fx.isCustom ? 'text-link' : 'text-foreground',
              )}
            >
              {fx.effectiveRate
                ? `1 ${fx.asset} = ৳${formatRate(fx.effectiveRate, 2)}`
                : `Set ${fx.asset}/BDT rate`}
            </Text>
            <Text className="text-muted-foreground text-xs">· {statusText}</Text>
            <Icon
              name="pencil"
              size={12}
              className={fx.isCustom ? 'text-link' : 'text-muted-foreground'}
            />
          </Pressable>

          {(fx.isCustom || fx.isSavedHistorical) && fx.liveRate ? (
            <Pressable
              role="button"
              aria-label="Reset to live rate"
              onPress={fx.resetToLive}
              className="bg-secondary min-h-9 flex-row items-center gap-1 rounded-full px-2.5 py-1.5 active:opacity-75"
            >
              <Icon name="refresh-cw" size={12} className="text-muted-foreground" />
              <Text className="text-muted-foreground text-xs font-medium">Live</Text>
            </Pressable>
          ) : null}
        </View>

        {previewLabel ? (
          <Text className="text-muted-foreground text-xs tabular-nums">{previewLabel}</Text>
        ) : null}
      </View>
    )
  }

  return (
    <View className="bg-card border-border w-full gap-3 rounded-lg border p-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-sm font-semibold">
          {labelPrefix ? `${labelPrefix} rate` : 'Exchange rate'} (1 {fx.asset} in BDT)
        </Text>
        {fx.liveRate ? (
          <Text className="text-muted-foreground text-xs tabular-nums">
            Live: ৳{formatRate(fx.liveRate, 2)}
          </Text>
        ) : null}
      </View>

      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <Input
            value={fx.draft}
            onChangeText={fx.setDraft}
            placeholder={fx.liveRate ? formatRate(fx.liveRate, 2) : '122.45'}
            keyboardType="decimal-pad"
            inputMode="decimal"
            className="tabular-nums"
            autoFocus
            onSubmitEditing={fx.applyDraft}
          />
        </View>
        <Button size="sm" onPress={fx.applyDraft}>
          <Text>Apply</Text>
        </Button>
      </View>

      {fx.error ? (
        <Text role="alert" className="text-destructive text-xs">
          {fx.error}
        </Text>
      ) : null}

      <View className="flex-row items-center justify-between">
        {fx.liveRate ? (
          <Pressable
            role="button"
            onPress={fx.resetToLive}
            className="flex-row items-center gap-1.5 py-1 active:opacity-70"
          >
            <Icon name="refresh-cw" size={13} className="text-link" />
            <Text className="text-link text-xs font-semibold">
              Reset to live (৳{formatRate(fx.liveRate, 2)})
            </Text>
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable role="button" onPress={fx.closeEditor} className="py-1 active:opacity-70">
          <Text className="text-muted-foreground text-xs font-medium">Cancel</Text>
        </Pressable>
      </View>
    </View>
  )
}
