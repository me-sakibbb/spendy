import { FIAT_CURRENCIES, initials, parseAmount, uuidv7 } from '@spendy/core'
import {
  Avatar,
  Button,
  Field,
  Icon,
  Input,
  PressableScale,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Switch,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../lib/query-keys'
import { useLedger, useServices } from '../../provider/services'
import { useSession } from '../auth/session'
import { FormError } from '../auth/components'
import { CategoryChip } from '../categories/components'
import { useCategories } from '../categories/hooks'
import { ContactPickerSheet } from '../contacts/components'
import {
  buildDisbursementDrafts,
  DisbursementEditor,
  resolveDisbursementContacts,
  type DisbursementEditorItem,
} from './components'
import { useReceivables, useSaveReceivable } from './hooks'

/** Add or edit a Receivable (F53, F54). Routes /receivables/new & /receivables/[id]/edit. */
export function ReceivableFormScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const { randomBytes } = useServices()
  const userId = useSession().session?.user.id
  const isEdit = Boolean(id)

  const receivables = useReceivables()
  const existing = id ? (receivables.data?.byId.get(id) ?? null) : null
  const categories = useCategories()
  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listContacts(),
  })

  const incomeCategories = useMemo(
    () => (categories.data?.all ?? []).filter((c) => c.kind === 'income' && !c.archived),
    [categories.data],
  )

  const [title, setTitle] = useState('')
  const [asset, setAsset] = useState<'BDT' | 'USD'>('BDT')
  const [amountStr, setAmountStr] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [contactId, setContactId] = useState<string | null>(null)
  const [payerName, setPayerName] = useState('')
  const [expectedAt, setExpectedAt] = useState<Date | null>(null)
  const [note, setNote] = useState('')

  const [hasDisbursement, setHasDisbursement] = useState(false)
  const [disbMode, setDisbMode] = useState<'lump' | 'itemized'>('itemized')
  const [lumpAmount, setLumpAmount] = useState('')
  const [lumpName, setLumpName] = useState('')
  const [items, setItems] = useState<DisbursementEditorItem[]>([])
  const [clientPickerOpen, setClientPickerOpen] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const { save, isPending, error } = useSaveReceivable()

  useEffect(() => {
    if (!existing) {
      if (!categoryId && incomeCategories[0]) setCategoryId(incomeCategories[0].id)
      return
    }
    setTitle(existing.title)
    setAsset(existing.asset)
    const div = 10n ** BigInt(existing.scale)
    const whole = existing.expectedAmount / div
    const frac = existing.expectedAmount % div
    setAmountStr(
      frac === 0n
        ? whole.toString()
        : `${whole}.${frac.toString().padStart(existing.scale, '0').replace(/0+$/, '')}`,
    )
    setCategoryId(existing.categoryId)
    setContactId(existing.contactId)
    const matchedContact = existing.contactId
      ? (contactsQuery.data ?? []).find((c) => c.id === existing.contactId)
      : undefined
    setPayerName(matchedContact?.name ?? existing.payerName ?? '')
    setExpectedAt(existing.expectedAt ? new Date(existing.expectedAt) : null)
    setNote(existing.note ?? '')

    if (existing.items.length > 0) {
      setHasDisbursement(true)
      setDisbMode('itemized')
      setItems(
        existing.items.map((it) => {
          const w = it.plannedAmount / div
          const f = it.plannedAmount % div
          return {
            id: it.id,
            contactId: it.contactId,
            recipientName: it.recipientName,
            amountStr:
              f === 0n
                ? w.toString()
                : `${w}.${f.toString().padStart(existing.scale, '0').replace(/0+$/, '')}`,
            dueAt: it.dueAt ? new Date(it.dueAt) : null,
          }
        }),
      )
    }
  }, [existing?.id, incomeCategories.length])

  const scale = asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale
  const parsedExpected = parseAmount(amountStr.trim().replace(/,/g, ''), scale) ?? 0n
  const contacts = contactsQuery.data ?? []

  async function handleSubmit() {
    setLocalError(null)
    if (!title.trim()) {
      setLocalError('Add a title')
      return
    }
    if (parsedExpected <= 0n) {
      setLocalError('Enter an expected amount')
      return
    }
    if (!categoryId) {
      setLocalError('Pick an income category')
      return
    }

    const drafts = hasDisbursement
      ? buildDisbursementDrafts(disbMode, lumpAmount, lumpName, items, scale, randomBytes)
      : []

    if (hasDisbursement && drafts.length === 0) {
      setLocalError('Add at least one disbursement amount (or turn off Disbursements)')
      return
    }

    let resolvedContactId = contactId
    let createdClientContact = false
    const trimmedPayer = payerName.trim()
    if (!resolvedContactId && trimmedPayer) {
      const lower = trimmedPayer.toLowerCase()
      const match = contacts.find((c) => !c.deleted && c.name.trim().toLowerCase() === lower)
      if (match) {
        resolvedContactId = match.id
      } else {
        resolvedContactId = uuidv7(randomBytes(10))
        await ledger.saveContact({
          id: resolvedContactId,
          name: trimmedPayer,
          phone: null,
          source: 'manual',
          updatedAt: new Date().toISOString(),
        })
        createdClientContact = true
      }
    }

    const { drafts: resolvedDrafts, createdAny } = hasDisbursement
      ? await resolveDisbursementContacts(drafts, contacts, ledger, randomBytes)
      : { drafts: [], createdAny: false }

    if (createdAny || createdClientContact) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) })
    }

    const newId = existing?.id ?? uuidv7(randomBytes(10))
    await save({
      id: newId,
      title: title.trim(),
      contactId: resolvedContactId,
      payerName: resolvedContactId ? null : trimmedPayer || null,
      categoryId,
      asset,
      expectedAmount: parsedExpected,
      expectedAt: expectedAt ? expectedAt.toISOString() : null,
      note: note.trim() || null,
      items: resolvedDrafts,
      updatedAt: new Date().toISOString(),
    })

    if (isEdit) router.back(ROUTES.receivable(newId))
    else router.replace(ROUTES.receivable(newId))
  }

  return (
    <Screen
      className="gap-5"
      footer={
        <View className="gap-3">
          <FormError message={localError ?? error} />
          <Button size="lg" onPress={() => void handleSubmit()} loading={isPending}>
            <Text>{isEdit ? 'Save changes' : 'Save receivable'}</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader
        title={isEdit ? 'Edit receivable' : 'New receivable'}
        onBack={() => router.back(ROUTES.receivables)}
      />

      <Field label="Title">
        <Input
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Freelance Project, Event Budget"
          maxLength={160}
        />
      </Field>

      <Field label="Currency">
        <SegmentedControl<'BDT' | 'USD'>
          label="Currency"
          options={[
            { value: 'BDT', label: 'BDT' },
            { value: 'USD', label: 'USD' },
          ]}
          value={asset}
          onChange={setAsset}
        />
      </Field>

      <Field label={`Expected amount (${asset})`}>
        <Input
          value={amountStr}
          onChangeText={setAmountStr}
          placeholder="0"
          keyboardType="decimal-pad"
        />
      </Field>

      <Field label="Income category">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-2"
        >
          {incomeCategories.map((cat) => (
            <CategoryChip
              key={cat.id}
              category={cat}
              selected={categoryId === cat.id}
              onPress={() => setCategoryId(cat.id)}
            />
          ))}
        </ScrollView>
      </Field>

      <Field label="From who / Client (optional)">
        <PressableScale
          onPress={() => setClientPickerOpen(true)}
          className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
        >
          {payerName.trim() ? (
            <>
              <Avatar initials={initials(payerName.trim())} />
              <Text className="min-w-0 flex-1 font-medium" numberOfLines={1}>
                {payerName.trim()}
              </Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation()
                  setContactId(null)
                  setPayerName('')
                }}
                hitSlop={8}
                aria-label="Clear client"
                className="h-7 w-7 items-center justify-center rounded-full active:opacity-70"
              >
                <Icon name="x" size={16} className="text-muted-foreground" />
              </Pressable>
            </>
          ) : (
            <>
              <View className="bg-card h-10 w-10 items-center justify-center rounded-full">
                <Icon name="user-plus" size={18} className="text-muted-foreground" />
              </View>
              <Text className="text-muted-foreground flex-1">Pick or add a person</Text>
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </>
          )}
        </PressableScale>
      </Field>

      <ContactPickerSheet
        open={clientPickerOpen}
        onClose={() => setClientPickerOpen(false)}
        contacts={contacts}
        mode="single"
        title="From who / Client"
        selectedId={contactId}
        onPick={(c) => {
          setContactId(c.id)
          setPayerName(c.name)
        }}
      />

      <DateTimeField
        label="Expected date (optional)"
        mode="date"
        value={expectedAt ?? new Date()}
        displayValue={expectedAt ? expectedAt.toLocaleDateString() : 'Not set'}
        onChange={(d) => setExpectedAt(d)}
      />

      {/* Disbursement section */}
      <View className="gap-3">
        <View className="bg-card border-border flex-row items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
          <View className="flex-1 flex-row items-center gap-2.5">
            <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
              <Icon name="hand-coins" size={17} className="text-link" />
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="text-sm font-semibold">Part of this is to disburse</Text>
              <Text className="text-muted-foreground text-xs">
                Excludes others’ share from your net income
              </Text>
            </View>
          </View>
          <Switch
            checked={hasDisbursement}
            onCheckedChange={setHasDisbursement}
            aria-label="Part of this is to disburse"
          />
        </View>

        {hasDisbursement ? (
          <DisbursementEditor
            asset={asset}
            scale={scale}
            totalMinor={parsedExpected}
            contacts={contacts}
            mode={disbMode}
            onModeChange={setDisbMode}
            lumpAmount={lumpAmount}
            onLumpAmountChange={setLumpAmount}
            lumpName={lumpName}
            onLumpNameChange={setLumpName}
            items={items}
            onItemsChange={setItems}
          />
        ) : null}
      </View>

      <Field label="Note (optional)">
        <Input value={note} onChangeText={setNote} placeholder="Optional details" maxLength={500} />
      </Field>
    </Screen>
  )
}
