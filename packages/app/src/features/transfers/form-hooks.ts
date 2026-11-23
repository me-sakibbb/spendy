import {
  applyAmountKey,
  baseRate,
  dayKey,
  formatDayHeading,
  formatMoney,
  formatTime,
  formatTypedAmount,
  impliedRate,
  parseAmount,
  toTypedAmount,
  transferFee,
  transferFormSchema,
  uuidv7,
  type AmountKey,
  type FeePreset,
  type TransferFormInput,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { useFxRateOverride } from '../../components/fx-rate-pill'
import type { Transfer, TransferDraft } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useLedger, useServices } from '../../provider/services'
import { useAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useInvalidateLedger, useQuickAddDefaults } from '../transactions/hooks'
import { useDeleteTransfer, useFeePresets } from './hooks'

/** Which amount the keypad is typing into. */
export type AmountTarget = 'amount' | 'received' | 'fee'

/** No fee, a catalog preset (recomputed as the amount changes), or a typed amount. */
export type FeeChoice = { type: 'none' } | { type: 'preset'; presetId: string } | { type: 'custom' }

const abs = (n: bigint) => (n < 0n ? -n : n)

function initialValues(existing: Transfer | null, accounts: Account[]): TransferFormInput {
  if (!existing) {
    return {
      fromAccountId: '',
      toAccountId: '',
      amount: '',
      receivedAmount: '',
      fee: '',
      occurredAt: new Date(),
      note: '',
    }
  }
  const scaleOf = (id: string) => accounts.find((a) => a.id === id)?.scale ?? 2
  const fromScale = scaleOf(existing.out.accountId)
  return {
    fromAccountId: existing.out.accountId,
    toAccountId: existing.in.accountId,
    amount: toTypedAmount(abs(existing.out.amount), fromScale),
    receivedAmount:
      existing.in.asset === existing.out.asset
        ? ''
        : toTypedAmount(existing.in.amount, scaleOf(existing.in.accountId)),
    fee: existing.fee ? toTypedAmount(abs(existing.fee.amount), fromScale) : '',
    occurredAt: new Date(existing.out.occurredAt),
    note: existing.out.note ?? '',
  }
}

/** An edited fee shows as its preset when the note and amount still match it, else as typed. */
function initialFeeChoice(existing: Transfer | null, presets: FeePreset[]): FeeChoice {
  if (!existing?.fee) return { type: 'none' }
  const fee = abs(existing.fee.amount)
  const preset = presets.find(
    (p) => p.name === existing.fee?.note && transferFee(abs(existing.out.amount), p) === fee,
  )
  return preset ? { type: 'preset', presetId: preset.id } : { type: 'custom' }
}

/**
 * Transfer add and edit (F16, F17). For edits, render it only once the transfer, accounts and
 * fee presets have loaded (see EditTransfer), so the initial values are right.
 */
export function useTransferEditor(existing: Transfer | null) {
  const router = useAppRouter()
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const invalidate = useInvalidateLedger()
  const accounts = useAccounts()
  const rates = useRates()
  const presets = useFeePresets()
  const defaults = useQuickAddDefaults()
  const deletion = useDeleteTransfer()
  const [staleEdit, setStaleEdit] = useState(false)
  const [target, setTarget] = useState<AmountTarget>('amount')
  const [feeChoice, setFeeChoice] = useState<FeeChoice>(() =>
    initialFeeChoice(existing, presets.data ?? []),
  )

  const form = useZodForm(transferFormSchema, initialValues(existing, accounts.data ?? []))
  const { fromAccountId, toAccountId, amount, receivedAmount, fee, occurredAt } = form.watch()

  // Active accounts, plus an edited transfer's archived accounts so they still show as picked.
  const accountOptions = useMemo(
    () =>
      (accounts.data ?? []).filter(
        (a) => !a.archived || a.id === existing?.out.accountId || a.id === existing?.in.accountId,
      ),
    [accounts.data, existing?.out.accountId, existing?.in.accountId],
  )
  const from = accountOptions.find((a) => a.id === fromAccountId)
  const to = accountOptions.find((a) => a.id === toAccountId)
  const fromScale = from?.scale ?? 2
  const fromAsset = from?.asset ?? 'BDT'
  const toAsset = to?.asset ?? 'BDT'
  const crossCurrency = Boolean(from && to && from.asset !== to.asset)
  const activeTarget: AmountTarget = target === 'received' && !crossCurrency ? 'amount' : target

  const fromLiveRate = rates.data ? baseRate(fromAsset, rates.data) : null
  const toLiveRate = rates.data ? baseRate(toAsset, rates.data) : null
  const fromFx = useFxRateOverride({
    asset: fromAsset,
    liveRate: fromLiveRate,
    initialRate: existing && existing.out.asset === fromAsset ? existing.out.rateToBase : null,
  })
  const toFx = useFxRateOverride({
    asset: toAsset,
    liveRate: toLiveRate,
    initialRate: existing && existing.in.asset === toAsset ? existing.in.rateToBase : null,
  })
  const sameForeignAsset = Boolean(from && to && fromAsset === toAsset && fromFx.isForeign)

  // New transfers start from the last used account.
  useEffect(() => {
    if (existing || form.getValues('fromAccountId') || !accounts.data || defaults.isPending) return
    const active = accounts.data.filter((a) => !a.archived)
    const fallback =
      active.find((a) => a.id === defaults.data?.accountId)?.id ?? active[0]?.id ?? ''
    if (fallback) form.setValue('fromAccountId', fallback)
  }, [existing, form, accounts.data, defaults.isPending, defaults.data?.accountId])

  // Presets for the From account's provider and currency (e.g. bKash cash-out on a bKash wallet).
  const presetOptions = useMemo(
    () =>
      from?.templateId
        ? (presets.data ?? []).filter(
            (p) => p.templateId === from.templateId && p.asset === from.asset,
          )
        : [],
    [presets.data, from?.templateId, from?.asset],
  )
  const preset =
    feeChoice.type === 'preset' ? presetOptions.find((p) => p.id === feeChoice.presetId) : undefined

  const sentMinor = parseAmount(amount, fromScale)
  const receivedMinor = to ? parseAmount(receivedAmount, to.scale) : null
  const presetFee = preset ? transferFee(sentMinor ?? 0n, preset) : null

  const feeLabel =
    feeChoice.type === 'none'
      ? 'No fee'
      : presetFee !== null
        ? formatMoney(presetFee, fromAsset, fromScale)
        : formatTypedAmount(fee, fromAsset)

  const rateLabel = useMemo(() => {
    if (!crossCurrency || !from || !to || sentMinor === null || receivedMinor === null) return null
    const rate = impliedRate(sentMinor, from.scale, receivedMinor, to.scale)
    if (rate === null) return null
    // Read the rate from the stronger currency: "1 USD = 122.45 BDT", never "1 BDT = 0.0082 USD".
    if (rate.startsWith('0.')) {
      const inverse = impliedRate(receivedMinor, to.scale, sentMinor, from.scale)
      return inverse ? `1 ${to.asset} = ${inverse} ${from.asset}` : null
    }
    return `1 ${from.asset} = ${rate} ${to.asset}`
  }, [crossCurrency, from, to, sentMinor, receivedMinor])

  const save = useMutation({
    mutationFn: (draft: TransferDraft) => ledger.saveTransfer(draft),
    onSuccess: async (applied) => {
      if (!applied) {
        setStaleEdit(true)
        return
      }
      await invalidate()
      router.back(existing ? ROUTES.activity : ROUTES.home)
    },
  })

  const submit = () =>
    void form.handleSubmit((values) => {
      if (!from || !to) return
      const minor = parseAmount(values.amount, from.scale)
      if (minor === null) {
        form.setError('amount', { message: `Use at most ${from.scale} decimal places` })
        return
      }
      if (minor === 0n) {
        form.setError('amount', { message: 'Enter an amount' })
        return
      }
      let received = minor
      if (crossCurrency) {
        const parsed = parseAmount(values.receivedAmount, to.scale)
        if (parsed === null || parsed === 0n) {
          form.setError('receivedAmount', {
            message:
              parsed === null && values.receivedAmount.trim()
                ? `Use at most ${to.scale} decimal places`
                : `Enter the amount received in ${to.asset}`,
          })
          return
        }
        received = parsed
      }
      let feeMinor = 0n
      if (feeChoice.type === 'preset' && preset) {
        feeMinor = transferFee(minor, preset)
      } else if (feeChoice.type === 'custom') {
        const parsed = values.fee.trim() ? parseAmount(values.fee, from.scale) : 0n
        if (parsed === null) {
          form.setError('fee', { message: `Use at most ${from.scale} decimal places` })
          return
        }
        feeMinor = parsed
      }

      setStaleEdit(false)
      const newId = () => uuidv7(randomBytes(10))
      save.mutate({
        groupId: existing?.groupId ?? newId(),
        outId: existing?.out.id ?? newId(),
        inId: existing?.in.id ?? newId(),
        feeId: existing?.fee?.id ?? newId(),
        fromAccountId: from.id,
        toAccountId: to.id,
        amount: minor,
        receivedAmount: received,
        fee: feeMinor,
        feeNote: feeChoice.type === 'preset' && preset ? preset.name : null,
        fromRate: fromFx.rateForSubmit,
        toRate: sameForeignAsset ? fromFx.rateForSubmit : toFx.rateForSubmit,
        occurredAt: values.occurredAt.toISOString(),
        note: values.note,
        // Edits keep the legs' original source; the RPC only sets it on insert.
        source: 'manual',
        updatedAt: new Date().toISOString(),
      })
    })()

  const pickFrom = (id: string) => {
    form.setValue('fromAccountId', id, { shouldValidate: form.formState.isSubmitted })
    if (id === form.getValues('toAccountId')) form.setValue('toAccountId', '')
    const next = accountOptions.find((a) => a.id === id)
    // A preset belongs to one provider; switching accounts drops it.
    if (feeChoice.type === 'preset' && next?.templateId !== from?.templateId) {
      setFeeChoice({ type: 'none' })
    }
  }

  return {
    form,
    isLoading: accounts.isPending || presets.isPending,
    accountOptions,
    fromAccountId,
    toAccountId,
    from,
    to,
    pickFrom,
    pickTo: (id: string) =>
      form.setValue('toAccountId', id, { shouldValidate: form.formState.isSubmitted }),
    crossCurrency,
    target: activeTarget,
    setTarget,
    amountLabel: formatTypedAmount(amount, fromAsset),
    receivedLabel: formatTypedAmount(receivedAmount, to?.asset ?? 'BDT'),
    feeLabel,
    rateLabel,
    fromFx,
    toFx,
    sameForeignAsset,
    sentMinor,
    receivedMinor,
    pressKey: (key: AmountKey) => {
      const validate = { shouldValidate: form.formState.isSubmitted }
      if (activeTarget === 'received') {
        form.setValue(
          'receivedAmount',
          applyAmountKey(receivedAmount, key, to?.scale ?? 2),
          validate,
        )
        return
      }
      if (activeTarget === 'fee') {
        // Typing over a preset starts from its computed fee.
        const base =
          presetFee !== null
            ? toTypedAmount(presetFee, fromScale)
            : feeChoice.type === 'none'
              ? ''
              : fee
        form.setValue('fee', applyAmountKey(base, key, fromScale), validate)
        setFeeChoice({ type: 'custom' })
        return
      }
      form.setValue('amount', applyAmountKey(amount, key, fromScale), validate)
    },
    decimalDisabled: (activeTarget === 'received' ? to?.scale : fromScale) === 0,
    presetOptions,
    feeChoice,
    pickNoFee: () => {
      setFeeChoice({ type: 'none' })
      form.setValue('fee', '')
      if (activeTarget === 'fee') setTarget('amount')
    },
    pickPreset: (presetId: string) => setFeeChoice({ type: 'preset', presetId }),
    pickCustomFee: () => {
      if (feeChoice.type !== 'custom') {
        form.setValue('fee', presetFee !== null ? toTypedAmount(presetFee, fromScale) : '')
        setFeeChoice({ type: 'custom' })
      }
      setTarget('fee')
    },
    occurredAt,
    occurredAtLabel: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    setOccurredAt: (date: Date) => form.setValue('occurredAt', date, { shouldValidate: true }),
    maxDate: new Date(),
    submit,
    isSubmitting: save.isPending,
    error: staleEdit
      ? 'This transfer was changed on another device. Go back and open it again.'
      : save.error
        ? errorMessage(save.error)
        : null,
    canDelete: Boolean(existing),
    // The rows leave the lists optimistically and the Undo toast is app-wide, so go back now.
    remove: () => {
      if (!existing) return
      deletion.remove(existing.groupId).catch(() => {})
      router.back(ROUTES.activity)
    },
    isDeleting: deletion.isPending,
  }
}

export type TransferEditor = ReturnType<typeof useTransferEditor>
