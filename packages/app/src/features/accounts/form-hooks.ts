import {
  ACCOUNT_COLORS,
  accountEditSchema,
  accountFormSchema,
  FIAT_CURRENCIES,
  formatMoney,
  nextAccountName,
  parseAmount,
  reconcileSchema,
  type AccountEditValues,
  type AccountFormValues,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useAssetTemplates, type AssetTemplate } from '../catalog/hooks'
import { useAssets, useInvalidateAccounts, type Account } from './hooks'

/** Add account (F4, F7): pick a catalog template or Custom, then fill in the details. */
export function useAddAccount() {
  const supabase = useSupabase()
  const router = useAppRouter()
  const invalidate = useInvalidateAccounts()
  const templates = useAssetTemplates()
  const [step, setStep] = useState<'pick' | 'details'>('pick')

  const form = useZodForm(accountFormSchema, {
    templateId: null,
    name: '',
    type: 'cash',
    asset: 'BDT',
    icon: 'wallet',
    color: ACCOUNT_COLORS[0],
    openingBalance: '',
  })

  const templateId = form.watch('templateId')
  const template = templates.data?.find((t) => t.id === templateId)
  const canPickCurrency = Boolean(
    template && (template.type === 'virtual_card' || template.type === 'stock_broker'),
  )
  const customAsset = form.watch('asset')
  // Most templates fix the currency; Virtual card, Stocks and Custom accounts let you pick BDT or USD.
  const currency =
    template && !canPickCurrency
      ? template.asset
      : { code: customAsset, scale: FIAT_CURRENCIES[customAsset].scale }

  /** `null` picks Custom. */
  function pick(next: AssetTemplate | null) {
    const name = nextAccountName(form.getValues('name'), template?.name ?? '', next?.name ?? '')
    const defaultFiat = next?.default_asset === 'USD' ? 'USD' : 'BDT'
    form.reset({
      ...form.getValues(),
      templateId: next?.id ?? null,
      name,
      asset: next ? defaultFiat : form.getValues('asset'),
      icon: next?.icon ?? 'wallet',
      color: next?.color ?? ACCOUNT_COLORS[0],
    })
    setStep('details')
  }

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
    void form.handleSubmit((values) => {
      const openingBalance = parseAmount(values.openingBalance || '0', currency.scale)
      if (openingBalance === null) {
        form.setError('openingBalance', { message: `Use at most ${currency.scale} decimal places` })
        return
      }
      create.mutate({ values, openingBalance })
    })()

  return {
    step,
    back: () => (step === 'details' ? setStep('pick') : router.back(ROUTES.money)),
    templates,
    template,
    isCustom: step === 'details' && !template,
    canPickCurrency: step === 'details' && canPickCurrency,
    currency,
    pick,
    form,
    submit,
    isSubmitting: create.isPending,
    error: create.error ? errorMessage(create.error) : null,
  }
}

/** Edit name, icon, color and net worth inclusion; type, currency and opening are fixed (F5). */
export function useEditAccount(account: Account) {
  const supabase = useSupabase()
  const router = useAppRouter()
  const invalidate = useInvalidateAccounts()

  const form = useZodForm(accountEditSchema, {
    name: account.name,
    icon: account.icon,
    color: account.color,
    includeInNetWorth: account.includeInNetWorth,
    showOnHome: account.showOnHome,
  })

  const save = useMutation({
    mutationFn: async (values: AccountEditValues) => {
      const { error } = await supabase
        .from('accounts')
        .update({
          name: values.name,
          icon: values.icon,
          color: values.color,
          include_in_net_worth: values.includeInNetWorth,
          show_on_home: values.showOnHome,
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
