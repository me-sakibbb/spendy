import {
  allocateCrossCurrencyContactRepayment,
  convertLoanAmount,
  displayAssetCode,
  evaluateCloseLoanPrompt,
  FIAT_CURRENCIES,
  formatMoney,
  initials,
  isPortfolioAccount,
  parseAmount,
  SMS_IMPORT_KIND_LABELS,
  SMS_IMPORT_KINDS,
  toTypedAmount,
  type EntryKind,
  type FiatCurrency,
  type LoanDirection,
  type SmsImportKind,
  type SmsTransferDirection,
} from '@spendy/core'
import {
  Avatar,
  BottomSheet,
  Button,
  Chip,
  cn,
  ConfirmDialog,
  Field,
  Icon,
  Input,
  PressableScale,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { FxRatePill, useFxRateOverride } from '../../components/fx-rate-pill'
import type { Contact, SmsImport } from '../../data/ledger'
import {
  defaultNonPortfolioAccountId,
  resolveAccountSelection,
  useRates,
  type Account,
} from '../accounts/hooks'
import { useAutoCategory, type Categories } from '../categories/hooks'
import { ContactPickerSheet, SelectableContactRow } from '../contacts/components'
import { groupOpenLoansByContact, useWriteOffLoanRemaining, type LoanView } from '../loans/hooks'
import type { ReceivableView } from '../receivables/hooks'
import type { RecurringRuleItem } from '../recurring'
import { useToast } from '../toast/toast'
import { AccountChips } from '../transactions/components'
import type { ConfirmSmsInput } from './hooks'

const TRANSFER_DIR_OPTIONS: { value: SmsTransferDirection; label: string }[] = [
  { value: 'out', label: 'Money out' },
  { value: 'in', label: 'Money in' },
]

const LOAN_DIR_OPTIONS: { value: LoanDirection; label: string }[] = [
  { value: 'lent', label: 'I lent' },
  { value: 'borrowed', label: 'I borrowed' },
]

/**
 * Edit & confirm sheet for a pending SMS / app-notification transaction (F51).
 * Supports Expense, Income, Transfer, Loan repayment, New loan, Receivable receipt,
 * Disbursement, and Recurring links.
 */
export function ReviewSmsSheet({
  item,
  accounts,
  categories,
  openLoans = [],
  contacts = [],
  receivables = [],
  recurringRules = [],
  isConfirming,
  isDismissing,
  isReanalyzing = false,
  onClose,
  onConfirm,
  onDismiss,
  onReanalyze,
}: {
  item: SmsImport | null
  accounts: Account[]
  categories: Categories | undefined
  openLoans?: LoanView[]
  contacts?: Contact[]
  receivables?: ReceivableView[]
  recurringRules?: RecurringRuleItem[]
  isConfirming: boolean
  isDismissing: boolean
  isReanalyzing?: boolean
  onClose: () => void
  onConfirm: (input: ConfirmSmsInput) => void
  onDismiss: (id: string) => void
  onReanalyze?: (item: SmsImport) => void
}) {
  const liveAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          !a.archived &&
          (a.asset === 'BDT' ||
            a.asset === 'USD' ||
            isPortfolioAccount(a.type) ||
            a.id === item?.accountId),
      ),
    [accounts, item?.accountId],
  )

  const [kind, setKind] = useState<SmsImportKind>('expense')
  const [transferDirection, setTransferDirection] = useState<SmsTransferDirection>('out')
  const [accountId, setAccountId] = useState<string>('')
  const [accountAsset, setAccountAsset] = useState<string>('')
  const [peerAccountId, setPeerAccountId] = useState<string>('')
  const [peerAsset, setPeerAsset] = useState<string>('')
  const [loanGroupKey, setLoanGroupKey] = useState<string>('')
  const openLoansRef = useRef(openLoans)
  openLoansRef.current = openLoans
  const [contactId, setContactId] = useState<string>('')
  const [loanDirection, setLoanDirection] = useState<LoanDirection>('lent')
  const [receivableId, setReceivableId] = useState<string>('')
  const [disbursementItemId, setDisbursementItemId] = useState<string>('')
  const [recurringRuleId, setRecurringRuleId] = useState<string>('')
  const [amountText, setAmountText] = useState('')
  const [feeText, setFeeText] = useState('')
  const [title, setTitle] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [categoryMode, setCategoryMode] = useState<'initial' | 'auto' | 'manual'>('initial')
  const [isResolvingCategory, setIsResolvingCategory] = useState(false)
  const toast = useToast()
  const { writeOff } = useWriteOffLoanRemaining()
  const [contactPickerOpen, setContactPickerOpen] = useState(false)
  const [pendingClose, setPendingClose] = useState<{
    input: ConfirmSmsInput
    shortfallLabel: string
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item) {
      setContactPickerOpen(false)
      setPendingClose(null)
      return
    }
    const itemAsset: FiatCurrency = item.asset === 'USD' ? 'USD' : 'BDT'
    const itemScale = FIAT_CURRENCIES[itemAsset].scale
    const initialAccountId =
      item.accountId ?? defaultNonPortfolioAccountId(liveAccounts) ?? liveAccounts[0]?.id ?? ''
    const initialAccount = liveAccounts.find((a) => a.id === initialAccountId)
    const initialPeerAccount = liveAccounts.find((a) => a.id === item.peerAccountId)
    setKind(item.kind ?? 'expense')
    setTransferDirection(item.transferDirection === 'in' ? 'in' : 'out')
    setAccountId(initialAccountId)
    setAccountAsset(initialAccount?.asset ?? '')
    setPeerAccountId(item.peerAccountId ?? '')
    setPeerAsset(initialPeerAccount?.asset ?? '')
    const matchedLoan = item.loanId
      ? openLoansRef.current.find((l) => l.id === item.loanId)
      : undefined
    setLoanGroupKey(
      matchedLoan ? `${matchedLoan.contactId}:${matchedLoan.direction}:${matchedLoan.asset}` : '',
    )
    setContactId(item.contactId ?? '')
    setLoanDirection(item.loanDirection === 'borrowed' ? 'borrowed' : 'lent')
    setReceivableId(item.receivableId ?? '')
    setDisbursementItemId(item.disbursementItemId ?? '')
    setRecurringRuleId(item.recurringRuleId ?? '')
    setAmountText(item.amount !== null ? toTypedAmount(item.amount, itemScale) : '')
    setFeeText(item.fee > 0n ? toTypedAmount(item.fee, itemScale) : '')
    setTitle(item.title ?? '')
    setCategoryId(item.categoryId)
    setCategoryMode('initial')
    setIsResolvingCategory(false)
    setContactPickerOpen(false)
    setPendingClose(null)
    setError(null)
  }, [item, liveAccounts])

  const selectedAccount = liveAccounts.find((a) => a.id === accountId)
  const accountSel = resolveAccountSelection(selectedAccount, accountAsset)
  const selectedPeer = liveAccounts.find((a) => a.id === peerAccountId)
  const peerSel = resolveAccountSelection(selectedPeer, peerAsset)
  const asset = accountSel.asset
  const scale = accountSel.scale

  const isEntryKind = kind === 'expense' || kind === 'income'
  const autoKind: EntryKind = kind === 'income' ? 'income' : 'expense'
  const auto = useAutoCategory(
    title,
    autoKind,
    Boolean(item) && isEntryKind && !recurringRuleId && categoryMode === 'auto',
  )

  const flatCategories = useMemo(() => {
    if (!categories || !isEntryKind) return []
    const groups = categories.groups[kind]
    return groups.flatMap((g) => [g.parent, ...g.children])
  }, [categories, isEntryKind, kind])

  const matchingLoans = useMemo(() => openLoans.filter((l) => l.status !== 'settled'), [openLoans])
  const contactLoanGroups = useMemo(() => groupOpenLoansByContact(matchingLoans), [matchingLoans])
  const selectedLoanGroup = contactLoanGroups.find((g) => g.key === loanGroupKey) ?? null
  const rates = useRates().data
  const isCrossCurrencyLoan = Boolean(
    kind === 'loan_repayment' && selectedLoanGroup && selectedLoanGroup.asset !== asset,
  )
  const loanFx = useFxRateOverride({
    asset: isCrossCurrencyLoan ? 'USD' : 'BDT',
    liveRate: rates?.usdBdt ?? null,
    initialRate: selectedLoanGroup?.rateToBase ?? null,
  })
  const parsedAmountPreview = parseAmount(amountText.trim().replace(/,/g, ''), scale)
  const crossCurrencyLoanCredit =
    isCrossCurrencyLoan && selectedLoanGroup && parsedAmountPreview && parsedAmountPreview > 0n
      ? convertLoanAmount(parsedAmountPreview, asset, selectedLoanGroup.asset, loanFx.effectiveRate)
      : null
  const crossCurrencyLoanCreditLabel =
    isCrossCurrencyLoan && selectedLoanGroup && crossCurrencyLoanCredit !== null
      ? formatMoney(crossCurrencyLoanCredit, selectedLoanGroup.asset, selectedLoanGroup.scale)
      : null
  const matchingReceivables = useMemo(
    () => receivables.filter((r) => r.remainingToReceive > 0n && r.asset === asset),
    [receivables, asset],
  )
  const matchingDisburseReceivables = useMemo(
    () => receivables.filter((r) => r.remainingToDisburse > 0n && r.asset === asset),
    [receivables, asset],
  )
  const selectedDisburseReceivable = useMemo(
    () => matchingDisburseReceivables.find((r) => r.id === receivableId) ?? null,
    [matchingDisburseReceivables, receivableId],
  )
  const matchingDisburseItems = useMemo(
    () =>
      (selectedDisburseReceivable?.itemViews ?? []).filter(
        (it) => it.remainingAmount > 0n || it.id === disbursementItemId,
      ),
    [selectedDisburseReceivable, disbursementItemId],
  )
  const matchingRecurring = useMemo(
    () => (isEntryKind ? recurringRules.filter((r) => r.kind === kind && !r.pausedAt) : []),
    [isEntryKind, kind, recurringRules],
  )
  const liveContacts = useMemo(() => contacts.filter((c) => !c.deleted), [contacts])
  const selectedContact = liveContacts.find((c) => c.id === contactId) ?? null

  useEffect(() => {
    if (!isEntryKind || recurringRuleId || categoryMode !== 'auto') return
    if (!auto.isDetecting && auto.status === 'ai' && auto.categoryId) {
      setCategoryId(auto.categoryId)
    }
  }, [isEntryKind, recurringRuleId, categoryMode, auto.isDetecting, auto.status, auto.categoryId])

  useEffect(() => {
    if (!isEntryKind) return
    if (categoryId && flatCategories.some((c) => c.id === categoryId)) return
    setCategoryId(flatCategories[0]?.id ?? null)
  }, [categoryId, flatCategories, isEntryKind])

  const showFeeField =
    kind !== 'receivable_receipt' &&
    !(isEntryKind && Boolean(recurringRuleId)) &&
    kind !== 'income' &&
    !(kind === 'loan' && loanDirection === 'borrowed')

  const busy = isConfirming || isDismissing || isResolvingCategory || isReanalyzing

  const handleConfirm = async () => {
    if (!item) return
    const parsedAmount = parseAmount(amountText.trim().replace(/,/g, ''), scale)
    if (!parsedAmount || parsedAmount <= 0n) {
      setError('Enter a valid amount')
      return
    }
    const cleanedFee = showFeeField ? feeText.trim().replace(/,/g, '') : ''
    const parsedFee = cleanedFee ? parseAmount(cleanedFee, scale) : 0n
    if (parsedFee === null || parsedFee < 0n) {
      setError('Enter a valid fee')
      return
    }
    if (!accountId || !accountSel.isValid) {
      setError('Pick an account holding')
      return
    }
    if (
      kind === 'transfer' &&
      (!peerAccountId || !peerSel.isValid || peerAccountId === accountId)
    ) {
      setError('Pick a different destination/source account holding for the transfer')
      return
    }
    if (kind === 'loan_repayment' && !selectedLoanGroup) {
      setError('Pick a person with an open loan')
      return
    }
    if (isCrossCurrencyLoan && (!loanFx.validateDraft() || !loanFx.effectiveRate)) {
      setError('Enter a valid USD/BDT exchange rate for this cross-currency loan')
      return
    }
    if (kind === 'loan' && (!contactId || !liveContacts.some((c) => c.id === contactId))) {
      setError('Pick a contact for this loan')
      return
    }
    if (
      kind === 'receivable_receipt' &&
      (!receivableId || !matchingReceivables.some((r) => r.id === receivableId))
    ) {
      setError(`Pick a pending ${asset} receivable`)
      return
    }
    if (
      kind === 'disbursement' &&
      (!receivableId || !matchingDisburseReceivables.some((r) => r.id === receivableId))
    ) {
      setError(`Pick a ${asset} receivable with remaining disbursement`)
      return
    }

    let resolvedCategoryId = categoryId
    if (isEntryKind && !recurringRuleId && categoryMode === 'auto' && auto.isDetecting) {
      setIsResolvingCategory(true)
      try {
        const picked = await auto.resolveNow(title, autoKind)
        if (picked && flatCategories.some((c) => c.id === picked)) {
          resolvedCategoryId = picked
          setCategoryId(picked)
        }
      } finally {
        setIsResolvingCategory(false)
      }
    }

    if (isEntryKind && !recurringRuleId && !resolvedCategoryId) {
      setError('Pick a category')
      return
    }

    const loanPlan =
      kind === 'loan_repayment' && selectedLoanGroup
        ? allocateCrossCurrencyContactRepayment(
            selectedLoanGroup.loans,
            parsedAmount,
            asset,
            selectedLoanGroup.asset,
            loanFx.effectiveRate,
          )
        : []
    if (kind === 'loan_repayment' && loanPlan.length === 0) {
      setError('Enter a valid amount and exchange rate')
      return
    }

    const payload: ConfirmSmsInput = {
      item,
      kind,
      transferDirection: kind === 'transfer' ? transferDirection : null,
      accountId,
      accountAsset: accountSel.asset,
      accountScale: accountSel.scale,
      peerAccountId: kind === 'transfer' ? peerAccountId : null,
      peerAsset: kind === 'transfer' ? peerSel.asset : undefined,
      peerScale: kind === 'transfer' ? peerSel.scale : undefined,
      amount: parsedAmount,
      fee: showFeeField ? parsedFee : 0n,
      title: title.trim() || 'SMS Transaction',
      categoryId: isEntryKind && !recurringRuleId ? resolvedCategoryId : null,
      loanId: kind === 'loan_repayment' ? (loanPlan[0]?.loanId ?? null) : null,
      loanAllocations:
        kind === 'loan_repayment'
          ? loanPlan.map((p) => ({
              loanId: p.loanId,
              amount: p.accountAmount,
              loanAmount: isCrossCurrencyLoan ? p.loanAmount : null,
            }))
          : undefined,
      rateToBase: isCrossCurrencyLoan ? loanFx.rateForSubmit : null,
      contactId: kind === 'loan' ? contactId : null,
      loanDirection: kind === 'loan' ? loanDirection : null,
      receivableId: kind === 'receivable_receipt' || kind === 'disbursement' ? receivableId : null,
      disbursementItemId: kind === 'disbursement' && disbursementItemId ? disbursementItemId : null,
      recurringRuleId: isEntryKind && recurringRuleId ? recurringRuleId : null,
      occurredAt: item.receivedAt,
    }

    if (kind === 'loan_repayment' && selectedLoanGroup && loanPlan.length > 0) {
      const lastLeg = loanPlan[loanPlan.length - 1]!
      const targetLoan = selectedLoanGroup.loans.find((l) => l.id === lastLeg.loanId)
      if (targetLoan) {
        const evalRes = evaluateCloseLoanPrompt(
          targetLoan.remaining,
          lastLeg.loanAmount,
          targetLoan.direction,
        )
        const shortfallLabel = formatMoney(evalRes.shortfall, targetLoan.asset, targetLoan.scale)
        if (evalRes.shouldPromptClose) {
          setPendingClose({ input: payload, shortfallLabel })
          return
        }
        if (evalRes.shouldAlertForgiven) {
          onConfirm(payload)
          toast.show({
            message: `${shortfallLabel} left on ${targetLoan.contactName}'s loan`,
            actionLabel: 'Mark as Loan Income',
            onAction: () =>
              void writeOff({
                loanId: targetLoan.id,
                accountId,
                direction: targetLoan.direction,
                shortfallLabel,
                occurredAt: item.receivedAt,
                note: title.trim() || null,
                rateToBase: isCrossCurrencyLoan ? loanFx.rateForSubmit : null,
                source: 'sms',
              }),
          })
          return
        }
      }
    }

    onConfirm(payload)
  }

  return (
    <>
      <BottomSheet
        open={Boolean(item) && !contactPickerOpen && !pendingClose}
        onClose={() => {
          if (!busy) {
            setContactPickerOpen(false)
            setPendingClose(null)
            onClose()
          }
        }}
        label="Review transaction"
      >
        {item ? (
          <View className="gap-4">
            <View className="flex-row items-start justify-between gap-2">
              <View className="min-w-0 flex-1 gap-1">
                <Text role="heading" className="text-lg font-semibold tracking-tight">
                  Review transaction
                </Text>
                <Text className="text-muted-foreground text-xs">
                  From {item.senderAddress} (
                  {item.sourceType === 'notification'
                    ? 'App'
                    : item.sourceType === 'connector'
                      ? 'Connector'
                      : 'SMS'}
                  ) ·{' '}
                  {item.parseMethod === 'ai'
                    ? 'Smart AI'
                    : item.parseMethod === 'regex'
                      ? 'On-device'
                      : 'Direct'}
                </Text>
              </View>
              {onReanalyze && item.rawBody && item.sourceType !== 'connector' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  loading={isReanalyzing}
                  onPress={() => onReanalyze(item)}
                >
                  <Icon name="sparkles" size={14} className="text-foreground" />
                  <Text className="text-xs">Re-analyze</Text>
                </Button>
              ) : null}
            </View>

            <ScrollView
              className="max-h-[480px]"
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-4 pb-1"
            >
              {item.rawBody ? (
                <View className="bg-secondary/60 border-border rounded-lg border p-3">
                  <Text className="text-muted-foreground text-xs leading-4">{item.rawBody}</Text>
                </View>
              ) : null}

              {item.aiReason || item.aiConfidence ? (
                <View
                  className={cn(
                    'flex-row items-start gap-2 rounded-lg border px-3 py-2.5',
                    item.aiConfidence === 'low'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'bg-secondary/40 border-border',
                  )}
                >
                  <Icon
                    name="sparkles"
                    size={14}
                    className={
                      item.aiConfidence === 'low'
                        ? 'mt-0.5 text-amber-600 dark:text-amber-400'
                        : 'text-primary mt-0.5'
                    }
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    {item.aiConfidence ? (
                      <Text
                        className={cn(
                          'text-[11px] font-semibold uppercase tracking-wide',
                          item.aiConfidence === 'low'
                            ? 'text-amber-600 dark:text-amber-400'
                            : item.aiConfidence === 'high'
                              ? 'text-income'
                              : 'text-muted-foreground',
                        )}
                      >
                        {item.aiConfidence} confidence
                      </Text>
                    ) : null}
                    {item.aiReason ? (
                      <Text className="text-muted-foreground text-xs leading-4">
                        {item.aiReason}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ) : null}

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerClassName="gap-2"
              >
                {SMS_IMPORT_KINDS.map((k) => (
                  <Chip
                    key={k}
                    label={SMS_IMPORT_KIND_LABELS[k]}
                    selected={kind === k}
                    onPress={() => {
                      setKind(k)
                      setError(null)
                      if (k === 'expense' || k === 'income') {
                        setRecurringRuleId('')
                        if (categories) {
                          const nextList = categories.groups[k].flatMap((g) => [
                            g.parent,
                            ...g.children,
                          ])
                          if (!categoryId || !nextList.some((c) => c.id === categoryId)) {
                            if (title.trim().length >= 2) setCategoryMode('auto')
                          }
                        }
                      }
                    }}
                  />
                ))}
              </ScrollView>

              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Field label={`Amount (${displayAssetCode(asset)})`}>
                    <Input
                      value={amountText}
                      onChangeText={setAmountText}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                    />
                  </Field>
                </View>
                {showFeeField ? (
                  <View className="flex-1">
                    <Field label="Fee (optional)">
                      <Input
                        value={feeText}
                        onChangeText={setFeeText}
                        keyboardType="decimal-pad"
                        placeholder="0"
                      />
                    </Field>
                  </View>
                ) : null}
              </View>

              <Field label="Title / Note">
                <Input
                  value={title}
                  onChangeText={(next) => {
                    setTitle(next)
                    if (categoryMode !== 'manual') setCategoryMode('auto')
                  }}
                  placeholder="e.g. Shwapno Groceries"
                  maxLength={120}
                />
              </Field>

              {kind === 'transfer' ? (
                <SegmentedControl
                  label="Transfer direction"
                  options={TRANSFER_DIR_OPTIONS}
                  value={transferDirection}
                  onChange={setTransferDirection}
                />
              ) : null}

              {kind === 'loan' ? (
                <SegmentedControl
                  label="Loan direction"
                  options={LOAN_DIR_OPTIONS}
                  value={loanDirection}
                  onChange={setLoanDirection}
                />
              ) : null}

              <Field label={kind === 'transfer' ? 'Primary account' : 'Account'}>
                <AccountChips
                  accounts={liveAccounts}
                  selectedId={accountId}
                  selectedAsset={accountSel.isValid ? accountAsset : ''}
                  onPick={(id, nextAsset) => {
                    setAccountId(id)
                    setAccountAsset(nextAsset ?? '')
                    if (id === peerAccountId) {
                      setPeerAccountId('')
                      setPeerAsset('')
                    }
                  }}
                />
              </Field>

              {kind === 'transfer' ? (
                <Field label={transferDirection === 'in' ? 'From account' : 'To account'}>
                  <AccountChips
                    accounts={liveAccounts.filter((a) => a.id !== accountId)}
                    selectedId={peerAccountId}
                    selectedAsset={peerSel.isValid ? peerAsset : ''}
                    onPick={(id, nextAsset) => {
                      setPeerAccountId(id)
                      setPeerAsset(nextAsset ?? '')
                    }}
                  />
                </Field>
              ) : kind === 'loan_repayment' ? (
                <Field label="Person with open loan">
                  {contactLoanGroups.length === 0 ? (
                    <Text className="text-muted-foreground text-sm">No open loans found.</Text>
                  ) : (
                    <View className="gap-2">
                      {contactLoanGroups.map((group) => {
                        const dirLabel = group.direction === 'lent' ? 'Owes you' : 'You owe'
                        const isDifferent = group.asset !== asset
                        const converted = isDifferent
                          ? convertLoanAmount(
                              group.totalRemaining,
                              group.asset,
                              asset,
                              group.rateToBase ?? rates?.usdBdt,
                            )
                          : group.totalRemaining
                        const displayAmountLabel =
                          converted !== null
                            ? formatMoney(converted, asset, scale)
                            : group.totalRemainingLabel
                        const displaySubtitle = isDifferent
                          ? `${dirLabel} · ${group.totalRemainingLabel} · ${group.subtitle}`
                          : `${dirLabel} · ${group.subtitle}`
                        return (
                          <SelectableContactRow
                            key={group.key}
                            name={group.contactName}
                            subtitle={displaySubtitle}
                            amountLabel={displayAmountLabel}
                            amountTone={group.direction === 'lent' ? 'income' : 'expense'}
                            badge={group.direction}
                            selected={loanGroupKey === group.key}
                            onPress={() => {
                              setLoanGroupKey(group.key)
                              setError(null)
                            }}
                          />
                        )
                      })}
                      {isCrossCurrencyLoan && selectedLoanGroup ? (
                        <View className="gap-2 pt-1">
                          <FxRatePill fx={loanFx} />
                          {crossCurrencyLoanCreditLabel ? (
                            <Text className="text-muted-foreground text-center text-xs">
                              Credits {crossCurrencyLoanCreditLabel} toward{' '}
                              {selectedLoanGroup.contactName}’s{' '}
                              {displayAssetCode(selectedLoanGroup.asset)} loan
                            </Text>
                          ) : null}
                        </View>
                      ) : selectedLoanGroup && selectedLoanGroup.openCount > 1 ? (
                        <Text className="text-muted-foreground text-xs">
                          Applies oldest-first across {selectedLoanGroup.openCount} open loans
                        </Text>
                      ) : null}
                    </View>
                  )}
                </Field>
              ) : kind === 'loan' ? (
                <Field label={loanDirection === 'lent' ? 'Lent to' : 'Borrowed from'}>
                  <PressableScale
                    onPress={() => setContactPickerOpen(true)}
                    className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
                  >
                    {selectedContact ? (
                      <>
                        <Avatar initials={initials(selectedContact.name)} />
                        <View className="min-w-0 flex-1">
                          <Text className="font-medium" numberOfLines={1}>
                            {selectedContact.name}
                          </Text>
                          {selectedContact.phone ? (
                            <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                              {selectedContact.phone}
                            </Text>
                          ) : null}
                        </View>
                      </>
                    ) : (
                      <>
                        <View className="bg-card h-10 w-10 items-center justify-center rounded-full">
                          <Icon name="user-plus" size={18} className="text-muted-foreground" />
                        </View>
                        <Text className="text-muted-foreground flex-1">Pick or add a person</Text>
                      </>
                    )}
                    <Icon name="chevron-right" size={18} className="text-muted-foreground" />
                  </PressableScale>
                </Field>
              ) : kind === 'receivable_receipt' ? (
                <Field label={`Pending ${asset} receivable`}>
                  {matchingReceivables.length === 0 ? (
                    <Text className="text-muted-foreground text-sm">
                      No pending {asset} receivables found.
                    </Text>
                  ) : (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerClassName="gap-2"
                    >
                      {matchingReceivables.map((rec) => (
                        <Chip
                          key={rec.id}
                          label={`${rec.title} · ${rec.remainingToReceiveLabel}`}
                          selected={receivableId === rec.id}
                          onPress={() => setReceivableId(rec.id)}
                        />
                      ))}
                    </ScrollView>
                  )}
                </Field>
              ) : kind === 'disbursement' ? (
                <View className="gap-4">
                  <Field label={`Receivable to disburse (${asset})`}>
                    {matchingDisburseReceivables.length === 0 ? (
                      <Text className="text-muted-foreground text-sm">
                        No {asset} receivables with remaining disbursements found.
                      </Text>
                    ) : (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerClassName="gap-2"
                      >
                        {matchingDisburseReceivables.map((rec) => (
                          <Chip
                            key={rec.id}
                            label={`${rec.title} · ${rec.remainingToDisburseLabel}`}
                            selected={receivableId === rec.id}
                            onPress={() => {
                              setReceivableId(rec.id)
                              setDisbursementItemId('')
                            }}
                          />
                        ))}
                      </ScrollView>
                    )}
                  </Field>

                  {selectedDisburseReceivable && matchingDisburseItems.length > 0 ? (
                    <Field label="Recipient / item (optional)">
                      <View className="gap-2">
                        <SelectableContactRow
                          name="Lump sum / general"
                          leadingIcon="hand-coins"
                          selected={!disbursementItemId}
                          onPress={() => setDisbursementItemId('')}
                        />
                        {matchingDisburseItems.map((it) => (
                          <SelectableContactRow
                            key={it.id}
                            name={it.recipientName}
                            amountLabel={it.remainingLabel}
                            selected={disbursementItemId === it.id}
                            onPress={() => setDisbursementItemId(it.id)}
                          />
                        ))}
                      </View>
                    </Field>
                  ) : null}
                </View>
              ) : (
                <>
                  {matchingRecurring.length > 0 ? (
                    <Field label="Link recurring bill (optional)">
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerClassName="gap-2"
                      >
                        <Chip
                          label="None"
                          selected={!recurringRuleId}
                          onPress={() => setRecurringRuleId('')}
                        />
                        {matchingRecurring.map((rule) => (
                          <Chip
                            key={rule.id}
                            label={`${rule.note} · ${rule.amountLabel}`}
                            selected={recurringRuleId === rule.id}
                            onPress={() => setRecurringRuleId(rule.id)}
                          />
                        ))}
                      </ScrollView>
                    </Field>
                  ) : null}

                  {!recurringRuleId ? (
                    <Field
                      label={
                        categoryMode === 'auto' && auto.isDetecting
                          ? 'Category · Detecting…'
                          : 'Category'
                      }
                    >
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                      >
                        <View className="flex-row gap-2">
                          {flatCategories.map((cat) => (
                            <Chip
                              key={cat.id}
                              label={cat.name}
                              selected={categoryId === cat.id}
                              onPress={() => {
                                setCategoryId(cat.id)
                                setCategoryMode('manual')
                              }}
                            />
                          ))}
                        </View>
                      </ScrollView>
                    </Field>
                  ) : null}
                </>
              )}

              {error ? <Text className="text-destructive text-sm">{error}</Text> : null}
            </ScrollView>

            <View className="flex-row gap-3">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={isConfirming || isResolvingCategory}
                loading={isDismissing}
                onPress={() => onDismiss(item.id)}
              >
                <Text>Dismiss</Text>
              </Button>
              <Button
                className="flex-[2]"
                disabled={isDismissing}
                loading={isConfirming || isResolvingCategory}
                onPress={() => void handleConfirm()}
              >
                <Text>Confirm &amp; Save</Text>
              </Button>
            </View>
          </View>
        ) : null}
      </BottomSheet>

      <ContactPickerSheet
        open={Boolean(item) && contactPickerOpen}
        onClose={() => setContactPickerOpen(false)}
        contacts={liveContacts}
        mode="single"
        title={loanDirection === 'lent' ? 'Lent to' : 'Borrowed from'}
        selectedId={contactId}
        onPick={(c) => setContactId(c.id)}
      />

      <ConfirmDialog
        open={Boolean(item) && Boolean(pendingClose)}
        title="Close this loan?"
        message={
          pendingClose
            ? `This leaves ${pendingClose.shortfallLabel} remaining. Close the loan and mark ${pendingClose.shortfallLabel} as Loan Expense, or keep it open as a partial payment?`
            : undefined
        }
        confirmLabel="Close loan"
        cancelLabel="Keep open"
        loading={isConfirming}
        onConfirm={() => {
          if (!pendingClose) return
          const next = { ...pendingClose.input, closeLoan: true }
          setPendingClose(null)
          onConfirm(next)
        }}
        onCancel={() => {
          if (!pendingClose) return
          const next = { ...pendingClose.input, closeLoan: false }
          setPendingClose(null)
          onConfirm(next)
        }}
      />
    </>
  )
}
