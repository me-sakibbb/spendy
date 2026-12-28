import {
  applyAmountKey,
  baseRate,
  dayKey,
  formatDayHeading,
  formatMoney,
  formatOneToOneTransferAmount,
  formatTime,
  formatTypedAmount,
  impliedRate,
  isUsdStablecoinPair,
  parseAmount,
  toTypedAmount,
  transferFee,
  transferFormSchema,
  uuidv7,
  type AmountKey,
  type FeePreset,
  type TransferFormInput,
} from '@spendy/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useFxRateOverride } from '../../components/fx-rate-pill'
import type { SmsImport, Transfer, TransferDraft } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useLedger, useServices } from '../../provider/services'
import {
  defaultNonPortfolioAccountId,
  resolveAccountSelection,
  useAccounts,
  useRates,
  type Account,
} from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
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
      fromAsset: '',
      toAccountId: '',
      toAsset: '',
      amount: '',
      receivedAmount: '',
      fee: '',
      occurredAt: new Date(),
      note: '',
    }
  }
  const scaleOf = (id: string, asset: string) => {
    const acc = accounts.find((a) => a.id === id)
    return acc?.holdings.find((h) => h.asset === asset)?.scale ?? acc?.scale ?? 2
  }
  const fromScale = scaleOf(existing.out.accountId, existing.out.asset)
  return {
    fromAccountId: existing.out.accountId,
    fromAsset: existing.out.asset,
    toAccountId: existing.in.accountId,
    toAsset: existing.in.asset,
    amount: toTypedAmount(abs(existing.out.amount), fromScale),
    receivedAmount:
      existing.in.asset === existing.out.asset
        ? ''
        : toTypedAmount(existing.in.amount, scaleOf(existing.in.accountId, existing.in.asset)),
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
export function useTransferEditor(
  existing: Transfer | null,
  options?: {
    initialFromAccountId?: string
    initialToAccountId?: string
    smsImport?: SmsImport | null
  },
) {
  const router = useAppRouter()
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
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
  const initializedRef = useRef(Boolean(existing))

  const form = useZodForm(transferFormSchema, initialValues(existing, accounts.data ?? []))
  const {
    fromAccountId,
    fromAsset,
    toAccountId,
    toAsset,
    amount,
    receivedAmount,
    fee,
    occurredAt,
  } = form.watch()
  const receivedTouchedRef = useRef(Boolean(existing))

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
  const fromSel = resolveAccountSelection(from, fromAsset)
  const toSel = resolveAccountSelection(to, toAsset)
  const fromScale = fromSel.scale
  const effectiveFromAsset = fromSel.asset
  const effectiveToAsset = toSel.asset
  const crossCurrency = Boolean(
    fromSel.isValid && toSel.isValid && effectiveFromAsset !== effectiveToAsset,
  )
  const isOneToOnePair = Boolean(
    fromSel.isValid && toSel.isValid && isUsdStablecoinPair(effectiveFromAsset, effectiveToAsset),
  )
  const activeTarget: AmountTarget = target === 'received' && !crossCurrency ? 'amount' : target

  const fromLiveRate = rates.data ? baseRate(effectiveFromAsset, rates.data) : null
  const toLiveRate = rates.data ? baseRate(effectiveToAsset, rates.data) : null
  const fromFx = useFxRateOverride({
    asset: effectiveFromAsset,
    liveRate: fromLiveRate,
    initialRate:
      existing && existing.out.asset === effectiveFromAsset ? existing.out.rateToBase : null,
  })
  const toFx = useFxRateOverride({
    asset: effectiveToAsset,
    liveRate: toLiveRate,
    initialRate: existing && existing.in.asset === effectiveToAsset ? existing.in.rateToBase : null,
  })
  const sameForeignAsset = Boolean(
    fromSel.isValid && toSel.isValid && effectiveFromAsset === effectiveToAsset && fromFx.isForeign,
  )

  // Prefill from a pending SMS / app-notification / connector import (re-runs if re-analyzed).
  const smsPrefillAppliedRef = useRef<string | null>(null)
  useEffect(() => {
    const sms = options?.smsImport
    if (existing || !sms || !accounts.data) return
    const key = `${sms.id}:${sms.updatedAt}`
    if (smsPrefillAppliedRef.current === key) return
    smsPrefillAppliedRef.current = key
    initializedRef.current = true

    const isIn = sms.transferDirection === 'in'
    const fromId = isIn ? sms.peerAccountId : sms.accountId
    const toId = isIn ? sms.accountId : sms.peerAccountId
    const fromAcc = fromId ? accountOptions.find((a) => a.id === fromId) : undefined
    const toAcc = toId ? accountOptions.find((a) => a.id === toId) : undefined

    if (fromAcc) {
      form.setValue('fromAccountId', fromAcc.id)
      form.setValue('fromAsset', fromAcc.asset)
    }
    if (toAcc) {
      form.setValue('toAccountId', toAcc.id)
      form.setValue('toAsset', toAcc.asset)
    }
    const asset = sms.asset ?? fromAcc?.asset ?? toAcc?.asset ?? 'BDT'
    const scale = fromAcc?.holdings.find((h) => h.asset === asset)?.scale ?? fromAcc?.scale ?? 2
    if (sms.amount !== null) {
      form.setValue('amount', toTypedAmount(sms.amount, scale))
    }
    if (sms.fee > 0n) {
      setFeeChoice({ type: 'custom' })
      form.setValue('fee', toTypedAmount(sms.fee, scale))
    }
    form.setValue('note', sms.title ?? sms.senderAddress)
    form.setValue('occurredAt', new Date(sms.receivedAt))
  }, [existing, options?.smsImport, accounts.data, accountOptions, form])

  // New transfers start from the requested pair (e.g. low-balance alert) or last used account.
  useEffect(() => {
    if (existing || options?.smsImport || initializedRef.current || !accounts.data) return
    const hasPresetPair = Boolean(options?.initialFromAccountId || options?.initialToAccountId)
    if (!hasPresetPair && defaults.isPending) return
    initializedRef.current = true

    const preferredFrom = options?.initialFromAccountId
      ? accountOptions.find((a) => a.id === options.initialFromAccountId)
      : undefined
    const fallbackId =
      preferredFrom?.id ?? defaultNonPortfolioAccountId(accounts.data, defaults.data?.accountId)
    const fromAcc = fallbackId ? accountOptions.find((a) => a.id === fallbackId) : undefined
    if (fromAcc && !form.getValues('fromAccountId')) {
      form.setValue('fromAccountId', fromAcc.id)
      form.setValue('fromAsset', fromAcc.asset)
    }

    if (options?.initialToAccountId) {
      const toAcc = accountOptions.find((a) => a.id === options.initialToAccountId)
      if (toAcc && toAcc.id !== (fromAcc?.id ?? form.getValues('fromAccountId'))) {
        form.setValue('toAccountId', toAcc.id)
        form.setValue('toAsset', toAcc.asset)
      }
    }
  }, [
    existing,
    accounts.data,
    accountOptions,
    defaults.isPending,
    defaults.data?.accountId,
    options?.initialFromAccountId,
    options?.initialToAccountId,
    form,
  ])

  // Auto-fill Received at 1:1 for USDT/USDC <-> USD transfers until the user edits Received.
  useEffect(() => {
    if (!isOneToOnePair || receivedTouchedRef.current) return
    const next = formatOneToOneTransferAmount(amount, toSel.scale)
    if (form.getValues('receivedAmount') !== next) {
      form.setValue('receivedAmount', next)
    }
  }, [isOneToOnePair, amount, toSel.scale, form])

  // Presets for the From account's provider and currency (e.g. bKash cash-out on a bKash wallet).
  const presetOptions = useMemo(
    () =>
      from?.templateId
        ? (presets.data ?? []).filter(
            (p) => p.templateId === from.templateId && p.asset === effectiveFromAsset,
          )
        : [],
    [presets.data, from?.templateId, effectiveFromAsset],
  )
  const preset =
    feeChoice.type === 'preset' ? presetOptions.find((p) => p.id === feeChoice.presetId) : undefined

  const sentMinor = parseAmount(amount, fromScale)
  const receivedMinor = toSel.isValid ? parseAmount(receivedAmount, toSel.scale) : null
  const presetFee = preset ? transferFee(sentMinor ?? 0n, preset) : null

  const feeLabel =
    feeChoice.type === 'none'
      ? 'No fee'
      : presetFee !== null
        ? formatMoney(presetFee, effectiveFromAsset, fromScale)
        : formatTypedAmount(fee, effectiveFromAsset)

  const rateLabel = useMemo(() => {
    if (
      !crossCurrency ||
      !fromSel.isValid ||
      !toSel.isValid ||
      sentMinor === null ||
      receivedMinor === null
    ) {
      return null
    }
    const rate = impliedRate(sentMinor, fromScale, receivedMinor, toSel.scale)
    if (rate === null) return null
    // Read the rate from the stronger currency: "1 USD = 122.45 BDT", never "1 BDT = 0.0082 USD".
    if (rate.startsWith('0.')) {
      const inverse = impliedRate(receivedMinor, toSel.scale, sentMinor, fromScale)
      return inverse ? `1 ${effectiveToAsset} = ${inverse} ${effectiveFromAsset}` : null
    }
    return `1 ${effectiveFromAsset} = ${rate} ${effectiveToAsset}`
  }, [
    crossCurrency,
    fromSel.isValid,
    toSel.isValid,
    fromScale,
    toSel.scale,
    effectiveFromAsset,
    effectiveToAsset,
    sentMinor,
    receivedMinor,
  ])

  const save = useMutation({
    mutationFn: async (draft: TransferDraft) => {
      const applied = await ledger.saveTransfer(draft)
      if (applied && options?.smsImport) {
        const isIn = options.smsImport.transferDirection === 'in'
        await ledger.markSmsImportConfirmed(options.smsImport.id, draft.groupId, draft.updatedAt, {
          kind: 'transfer',
          transferDirection: options.smsImport.transferDirection ?? 'out',
          accountId: isIn ? draft.toAccountId : draft.fromAccountId,
          peerAccountId: isIn ? draft.fromAccountId : draft.toAccountId,
          amount: draft.amount,
          fee: draft.fee,
          title: draft.note || 'Transfer',
          categoryId: null,
          loanId: null,
          contactId: null,
          loanDirection: null,
          receivableId: null,
          disbursementItemId: null,
          recurringRuleId: null,
        })
      }
      return applied
    },
    onSuccess: async (applied) => {
      if (!applied) {
        setStaleEdit(true)
        return
      }
      await Promise.all([
        invalidate(),
        options?.smsImport
          ? queryClient.invalidateQueries({ queryKey: queryKeys.smsImportsPending(userId) })
          : Promise.resolve(),
      ])
      router.back(existing || options?.smsImport ? ROUTES.activity : ROUTES.home)
    },
  })

  const submit = () =>
    void form.handleSubmit((values) => {
      if (!from || !fromSel.isValid) {
        form.setError('fromAccountId', { message: 'Pick a holding' })
        return
      }
      if (!to || !toSel.isValid) {
        form.setError('toAccountId', { message: 'Pick a holding' })
        return
      }
      const minor = parseAmount(values.amount, fromScale)
      if (minor === null) {
        form.setError('amount', { message: `Use at most ${fromScale} decimal places` })
        return
      }
      if (minor === 0n) {
        form.setError('amount', { message: 'Enter an amount' })
        return
      }
      let received = minor
      if (crossCurrency) {
        const parsed = parseAmount(values.receivedAmount, toSel.scale)
        if (parsed === null || parsed === 0n) {
          form.setError('receivedAmount', {
            message:
              parsed === null && values.receivedAmount.trim()
                ? `Use at most ${toSel.scale} decimal places`
                : `Enter the amount received in ${effectiveToAsset}`,
          })
          return
        }
        received = parsed
      }
      let feeMinor = 0n
      if (feeChoice.type === 'preset' && preset) {
        feeMinor = transferFee(minor, preset)
      } else if (feeChoice.type === 'custom') {
        const parsed = values.fee.trim() ? parseAmount(values.fee, fromScale) : 0n
        if (parsed === null) {
          form.setError('fee', { message: `Use at most ${fromScale} decimal places` })
          return
        }
        feeMinor = parsed
      }

      if (!fromFx.validateDraft() || (!sameForeignAsset && !toFx.validateDraft())) return

      setStaleEdit(false)
      const newId = () => uuidv7(randomBytes(10))
      save.mutate({
        groupId: existing?.groupId ?? newId(),
        outId: existing?.out.id ?? newId(),
        inId: existing?.in.id ?? newId(),
        feeId: existing?.fee?.id ?? newId(),
        fromAccountId: from.id,
        fromAsset: effectiveFromAsset,
        toAccountId: to.id,
        toAsset: effectiveToAsset,
        amount: minor,
        receivedAmount: received,
        fee: feeMinor,
        feeNote: feeChoice.type === 'preset' && preset ? preset.name : null,
        fromRate: fromFx.rateForSubmit,
        toRate: sameForeignAsset ? fromFx.rateForSubmit : toFx.rateForSubmit,
        occurredAt: values.occurredAt.toISOString(),
        note: values.note,
        // Edits keep the legs' original source; the RPC only sets it on insert.
        source: options?.smsImport ? 'sms' : 'manual',
        updatedAt: new Date().toISOString(),
      })
    })()

  const pickFrom = (id: string, asset?: string) => {
    form.setValue('fromAccountId', id, { shouldValidate: form.formState.isSubmitted })
    form.setValue('fromAsset', asset ?? '')
    if (id === form.getValues('toAccountId')) {
      form.setValue('toAccountId', '')
      form.setValue('toAsset', '')
    }
    receivedTouchedRef.current = false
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
    fromAsset: fromSel.isValid ? effectiveFromAsset : '',
    toAccountId,
    toAsset: toSel.isValid ? effectiveToAsset : '',
    from,
    to,
    fromScale,
    toScale: toSel.scale,
    pickFrom,
    pickTo: (id: string, asset?: string) => {
      form.setValue('toAccountId', id, { shouldValidate: form.formState.isSubmitted })
      form.setValue('toAsset', asset ?? '')
      receivedTouchedRef.current = false
    },
    crossCurrency,
    isOneToOnePair,
    target: activeTarget,
    setTarget,
    amountLabel: formatTypedAmount(amount, effectiveFromAsset),
    receivedLabel: formatTypedAmount(receivedAmount, toSel.isValid ? effectiveToAsset : 'BDT'),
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
        const nextReceived = applyAmountKey(receivedAmount, key, toSel.scale)
        receivedTouchedRef.current = nextReceived.length > 0
        form.setValue('receivedAmount', nextReceived, validate)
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
    decimalDisabled: (activeTarget === 'received' ? toSel.scale : fromScale) === 0,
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
