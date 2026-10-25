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
import { useInvalidateAccounts, type Account } from './hooks'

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
  const customAsset = form.watch('asset')
  // A template fixes the currency; custom accounts pick BDT or USD.
  const currency = template
    ? template.asset
    : { code: customAsset, scale: FIAT_CURRENCIES[customAsset].scale }

  /** `null` picks Custom. */
  function pick(next: AssetTemplate | null) {
    const name = nextAccountName(form.getValues('name'), template?.name ?? '', next?.name ?? '')
    form.reset({
      ...form.getValues(),
      templateId: next?.id ?? null,
      name,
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
        ...(values.templateId ? {} : { p_type: values.type, p_asset: values.asset }),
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

/** Reconcile (F5): set the real balance; the difference is saved as one adjustment entry. */
export function useReconcileAccount(account: Account) {
  const supabase = useSupabase()
  const router = useAppRouter()
  const invalidate = useInvalidateAccounts()
  const form = useZodForm(reconcileSchema, { actualBalance: '', note: '' })

  const actual = parseAmount(form.watch('actualBalance') || '', account.scale)
  const difference = actual === null ? null : actual - account.balance
  const differenceLabel =
    difference === null
      ? null
      : difference === 0n
        ? 'Matches the current balance. Nothing to change.'
        : `${difference > 0n ? '+' : ''}${formatMoney(difference, account.asset, account.scale)} adjustment`

  const reconcile = useMutation({
    mutationFn: async ({ amount, note }: { amount: bigint; note: string }) => {
      const { error } = await supabase.rpc('reconcile_account', {
        p_account_id: account.id,
        p_actual_balance: amount.toString(),
        p_note: note,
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
      const amount = parseAmount(values.actualBalance, account.scale)
      if (amount === null) {
        form.setError('actualBalance', { message: `Use at most ${account.scale} decimal places` })
        return
      }
      reconcile.mutate({ amount, note: values.note })
    })()

  return {
    form,
    differenceLabel,
    submit,
    isSubmitting: reconcile.isPending,
    error: reconcile.error ? errorMessage(reconcile.error) : null,
  }
}
