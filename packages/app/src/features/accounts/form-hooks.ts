import {
  ACCOUNT_COLORS,
  ACCOUNT_GROUP_META,
  ACCOUNT_TYPES,
  CUSTOM_ACCOUNT_TYPES,
  accountEditSchema,
  accountFormSchema,
  defaultAccountIsLiquid,
  FIAT_CURRENCIES,
  formatMoney,
  nextAccountName,
  parseAmount,
  reconcileSchema,
  toTypedAmount,
  type AccountEditValues,
  type AccountFormValues,
  type AccountType,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import {
  GENERIC_TEMPLATE_NAMES,
  groupAssetTemplates,
  useAssetTemplates,
  type AssetTemplate,
} from '../catalog/hooks'
import {
  useAssets,
  useAutoAccountLiquidity,
  useInvalidateAccounts,
  type Account,
  type AutoLiquidityStatus,
} from './hooks'

function liquidityAutoHint(status: AutoLiquidityStatus): string | null {
  switch (status) {
    case 'ai':
      return 'Picked by AI from the account name and type.'
    case 'disabled':
      return 'Cloud AI is off — using type default.'
    case 'limited':
      return 'Daily AI limit reached — using type default.'
    case 'unavailable':
    case 'fallback':
      return 'AI unavailable — using type default.'
    case 'idle':
    case 'detecting':
      return null
  }
}

/** Add account (F4, F7): pick a catalog template (grouped by type when 2+ exist) or Custom. */
export function useAddAccount() {
  const supabase = useSupabase()
  const router = useAppRouter()
  const requestedTypeRaw = useSearchParam('type')
  const requestedType: AccountType | null = (ACCOUNT_TYPES as readonly string[]).includes(
    requestedTypeRaw ?? '',
  )
    ? (requestedTypeRaw as AccountType)
    : null
  const invalidate = useInvalidateAccounts()
  const templates = useAssetTemplates()
  const [step, setStep] = useState<'pick' | 'pick-group' | 'details'>('pick')
  const [pickedGroupType, setPickedGroupType] = useState<AccountType | null>(null)
  const [liquidityMode, setLiquidityMode] = useState<'auto' | 'manual'>('auto')

  const form = useZodForm(accountFormSchema, {
    templateId: null,
    name: '',
    type: 'cash',
    asset: 'BDT',
    icon: 'wallet',
    color: ACCOUNT_COLORS[0],
    openingBalance: '',
    isLiquid: true,
  })

  const allTemplates = useMemo(() => templates.data ?? [], [templates.data])
  const { templatesByType, topLevelEntries, namedTemplatesForType, genericTemplateForType } =
    useMemo(() => groupAssetTemplates(allTemplates), [allTemplates])

  const groupTemplates = useMemo(
    () => (pickedGroupType ? namedTemplatesForType(pickedGroupType) : []),
    [pickedGroupType, namedTemplatesForType],
  )
  const genericGroupTemplate = useMemo(
    () => (pickedGroupType ? genericTemplateForType(pickedGroupType) : undefined),
    [pickedGroupType, genericTemplateForType],
  )

  const templateId = form.watch('templateId')
  const template = allTemplates.find((t) => t.id === templateId)
  const customType = form.watch('type')
  const watchedName = form.watch('name')
  const watchedIsLiquid = form.watch('isLiquid')
  const effectiveType: AccountType = template ? (template.type as AccountType) : customType
  const canPickCurrency = Boolean(
    template &&
    ((template.type === 'virtual_card' &&
      GENERIC_TEMPLATE_NAMES.has(template.name.toLowerCase())) ||
      template.type === 'stock_broker'),
  )
  const customAsset = form.watch('asset')
  // Most templates fix the currency; generic Virtual card, Stocks and Custom accounts let you pick BDT or USD.
  const currency =
    template && !canPickCurrency
      ? template.asset
      : { code: customAsset, scale: FIAT_CURRENCIES[customAsset].scale }

  const autoLiquidity = useAutoAccountLiquidity(
    watchedName,
    effectiveType,
    currency.code,
    step === 'details' && liquidityMode === 'auto',
  )

  useEffect(() => {
    if (liquidityMode !== 'auto') return
    if (form.getValues('isLiquid') !== autoLiquidity.isLiquid) {
      form.setValue('isLiquid', autoLiquidity.isLiquid)
    }
  }, [liquidityMode, autoLiquidity.isLiquid, form])

  /** `null` picks Custom (optionally pre-filled with `customType`). */
  const pick = useCallback(
    (next: AssetTemplate | null, customType?: AccountType) => {
      const currentTemplate = allTemplates.find((t) => t.id === form.getValues('templateId'))
      const name = nextAccountName(
        form.getValues('name'),
        currentTemplate?.name ?? '',
        next?.name ?? '',
      )
      const defaultFiat = next?.default_asset === 'USD' ? 'USD' : 'BDT'
      const meta = customType ? ACCOUNT_GROUP_META[customType] : undefined
      const resolvedCustomType =
        customType && (CUSTOM_ACCOUNT_TYPES as readonly string[]).includes(customType)
          ? (customType as (typeof CUSTOM_ACCOUNT_TYPES)[number])
          : 'cash'
      setLiquidityMode('auto')
      form.reset({
        ...form.getValues(),
        templateId: next?.id ?? null,
        type: next ? form.getValues('type') : resolvedCustomType,
        name,
        asset: next ? defaultFiat : form.getValues('asset'),
        icon: next?.icon ?? meta?.icon ?? 'wallet',
        color: next?.color ?? meta?.color ?? ACCOUNT_COLORS[0],
        isLiquid: defaultAccountIsLiquid(next ? (next.type as AccountType) : resolvedCustomType),
      })
      setStep('details')
    },
    [allTemplates, form],
  )

  const appliedRequestedType = useRef(false)
  useEffect(() => {
    if (!requestedType || appliedRequestedType.current || allTemplates.length === 0) return
    appliedRequestedType.current = true
    const group = templatesByType.get(requestedType) ?? []
    if (group.length > 1) {
      setPickedGroupType(requestedType)
      setStep('pick-group')
    } else if (group.length === 1) {
      pick(group[0]!)
    } else {
      pick(null, requestedType)
    }
  }, [requestedType, allTemplates.length, templatesByType, pick])

  const create = useMutation({
    mutationFn: async ({
      values,
      openingBalance,
    }: {
      values: AccountFormValues
      openingBalance: bigint
    }) => {
      const { data, error } = await supabase.rpc('create_account', {
        // Null for custom accounts; the generated type doesn't model the SQL null.
        p_template_id: values.templateId as string,
        p_name: values.name,
        p_icon: values.icon,
        p_color: values.color,
        p_opening_balance: openingBalance.toString(),
        p_is_liquid: values.isLiquid,
        ...(values.templateId
          ? canPickCurrency
            ? { p_asset: values.asset }
            : {}
          : { p_type: values.type, p_asset: values.asset }),
      })
      if (error) throw error
      return data
    },
    onSuccess: async (id) => {
      await invalidate()
      router.replace(ROUTES.account(id))
    },
  })

  const submit = () =>
    void form.handleSubmit(async (values) => {
      const openingBalance = parseAmount(values.openingBalance || '0', currency.scale)
      if (openingBalance === null) {
        form.setError('openingBalance', { message: `Use at most ${currency.scale} decimal places` })
        return
      }
      const resolvedIsLiquid =
        liquidityMode === 'auto' && autoLiquidity.isDetecting
          ? await autoLiquidity.resolveNow(values.name, effectiveType, currency.code)
          : values.isLiquid
      create.mutate({
        values: { ...values, isLiquid: resolvedIsLiquid },
        openingBalance,
      })
    })()

  return {
    step,
    back: () => {
      if (step === 'details') {
        if (pickedGroupType) {
          setStep('pick-group')
        } else if (requestedType) {
          router.back(ROUTES.accountGroup(requestedType))
        } else {
          setStep('pick')
        }
      } else if (step === 'pick-group') {
        if (requestedType) {
          router.back(ROUTES.accountGroup(requestedType))
        } else {
          setPickedGroupType(null)
          setStep('pick')
        }
      } else {
        router.back(ROUTES.money)
      }
    },
    templates,
    topLevelEntries,
    pickedGroupType,
    groupTemplates,
    genericGroupTemplate,
    openGroup: (type: AccountType) => {
      setPickedGroupType(type)
      setStep('pick-group')
    },
    template,
    isCustom: step === 'details' && !template,
    canPickCurrency: step === 'details' && canPickCurrency,
    currency,
    pick,
    form,
    liquidityMode,
    isLiquid: watchedIsLiquid,
    isDetectingLiquidity: autoLiquidity.isDetecting,
    autoLiquidityHint: liquidityMode === 'auto' ? liquidityAutoHint(autoLiquidity.status) : null,
    switchLiquidityToAuto: () => setLiquidityMode('auto'),
    pickLiquidity: (next: boolean) => {
      setLiquidityMode('manual')
      form.setValue('isLiquid', next, { shouldDirty: true })
    },
    submit,
    isSubmitting: create.isPending,
    error: create.error ? errorMessage(create.error) : null,
  }
}

/** Edit name, icon, color, provider preset, and net worth inclusion; type, currency and opening are fixed (F5). */
export function useEditAccount(account: Account) {
  const supabase = useSupabase()
  const router = useAppRouter()
  const invalidate = useInvalidateAccounts()
  const templates = useAssetTemplates()
  const [templateId, setTemplateId] = useState<string | null>(account.templateId)

  const form = useZodForm(accountEditSchema, {
    name: account.name,
    icon: account.icon,
    color: account.color,
    includeInNetWorth: account.includeInNetWorth,
    showOnHome: account.showOnHome,
    isLiquid: account.isLiquid,
    lowBalanceThreshold:
      account.lowBalanceThresholdBase > 0n
        ? toTypedAmount(account.lowBalanceThresholdBase, FIAT_CURRENCIES.BDT.scale)
        : '0',
  })

  const compatibleAll = useMemo(
    () =>
      (templates.data ?? []).filter(
        (t) =>
          t.type === account.type &&
          (t.default_asset === account.asset || GENERIC_TEMPLATE_NAMES.has(t.name.toLowerCase())),
      ),
    [templates.data, account.type, account.asset],
  )
  const compatibleTemplates = useMemo(
    () => compatibleAll.filter((t) => !GENERIC_TEMPLATE_NAMES.has(t.name.toLowerCase())),
    [compatibleAll],
  )
  const genericTemplate = useMemo(
    () => compatibleAll.find((t) => GENERIC_TEMPLATE_NAMES.has(t.name.toLowerCase())) ?? null,
    [compatibleAll],
  )

  function pickTemplate(next: AssetTemplate | null) {
    setTemplateId(next?.id ?? null)
    if (next) {
      form.setValue('icon', next.icon, { shouldDirty: true })
      form.setValue('color', next.color, { shouldDirty: true })
    }
  }

  const save = useMutation({
    mutationFn: async (values: AccountEditValues) => {
      const rawThreshold = values.lowBalanceThreshold.trim()
      const thresholdBase =
        rawThreshold === '' ? 0n : parseAmount(rawThreshold, FIAT_CURRENCIES.BDT.scale)
      if (thresholdBase === null || thresholdBase < 0n) {
        throw new Error('Enter a valid BDT amount (or 0 to turn off)')
      }
      const { error } = await supabase
        .from('accounts')
        .update({
          name: values.name,
          icon: values.icon,
          color: values.color,
          template_id: templateId,
          include_in_net_worth: values.includeInNetWorth,
          show_on_home: values.showOnHome,
          is_liquid: values.isLiquid,
          low_balance_threshold_base: Number(thresholdBase),
          updated_at: new Date().toISOString(),
        })
        .eq('id', account.id)
      if (error) throw error
    },
    onSuccess: async () => {
      await invalidate()
      router.back(ROUTES.account(account.id))
    },
  })

  return {
    form,
    compatibleTemplates,
    genericTemplate,
    templateId,
    pickTemplate,
    submit: () => void form.handleSubmit((values) => save.mutate(values))(),
    isSubmitting: save.isPending,
    error: save.error ? errorMessage(save.error) : null,
  }
}

/** Reconcile (F5, F33): set the real balance for the account (or one coin on a crypto exchange). */
export function useReconcileAccount(account: Account, assetCode?: string) {
  const supabase = useSupabase()
  const router = useAppRouter()
  const invalidate = useInvalidateAccounts()
  const assets = useAssets()
  const form = useZodForm(reconcileSchema, { actualBalance: '', note: '' })

  const targetAsset =
    assetCode && (account.type === 'crypto_exchange' || account.type === 'stock_broker')
      ? assetCode
      : account.asset
  const holding = account.holdings.find((h) => h.asset === targetAsset)
  const assetMeta = assets.data?.byCode.get(targetAsset)
  const targetScale = holding?.scale ?? assetMeta?.scale ?? account.scale
  const currentBalance = holding?.balance ?? (targetAsset === account.asset ? account.balance : 0n)
  const currentBalanceLabel = formatMoney(currentBalance, targetAsset, targetScale)

  const actual = parseAmount(form.watch('actualBalance') || '', targetScale)
  const difference = actual === null ? null : actual - currentBalance
  const differenceLabel =
    difference === null
      ? null
      : difference === 0n
        ? 'Matches the current balance. Nothing to change.'
        : `${difference > 0n ? '+' : ''}${formatMoney(difference, targetAsset, targetScale)} adjustment`

  const reconcile = useMutation({
    mutationFn: async ({ amount, note }: { amount: bigint; note: string }) => {
      const { error } = await supabase.rpc('reconcile_account', {
        p_account_id: account.id,
        p_actual_balance: amount.toString(),
        p_note: note,
        p_asset: targetAsset,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await invalidate()
      router.back(ROUTES.account(account.id))
    },
  })

  const submit = () =>
    void form.handleSubmit((values) => {
      const amount = parseAmount(values.actualBalance, targetScale)
      if (amount === null) {
        form.setError('actualBalance', { message: `Use at most ${targetScale} decimal places` })
        return
      }
      reconcile.mutate({ amount, note: values.note })
    })()

  return {
    form,
    targetAsset,
    currentBalanceLabel,
    differenceLabel,
    submit,
    isSubmitting: reconcile.isPending,
    error: reconcile.error ? errorMessage(reconcile.error) : null,
  }
}
