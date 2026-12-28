import { initials, normalizePhone } from '@spendy/core'
import {
  AccountMark,
  Avatar,
  BottomSheet,
  Button,
  cn,
  Icon,
  ListRow,
  PressableScale,
  SearchInput,
  Text,
} from '@spendy/ui'
import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { Contact } from '../../data/ledger'
import { useHaptics } from '../../provider/services'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { errorMessage } from '../auth/errors'
import {
  useContactEditor,
  useDevicePhoneContacts,
  useEnsurePhoneContact,
  type ContactBalanceView,
  type PickedContact,
  type usePhoneContactImport,
} from './hooks'

const MAX_PHONE_ROWS = 50

const TONE_CLASS = {
  income: 'text-income',
  expense: 'text-expense',
  neutral: 'text-muted-foreground',
} as const

/**
 * Vertical selectable contact row styled like LoanCard / ContactRow, used in
 * loan repayment and disbursement recipient pickers.
 */
export function SelectableContactRow({
  name,
  subtitle,
  amountLabel,
  amountTone = 'neutral',
  badge = null,
  leadingIcon,
  selected,
  onPress,
}: {
  name: string
  subtitle?: string | null
  amountLabel?: string | null
  amountTone?: 'income' | 'expense' | 'neutral'
  badge?: 'lent' | 'borrowed' | null
  leadingIcon?: ComponentProps<typeof Icon>['name']
  selected: boolean
  onPress: () => void
}) {
  return (
    <PressableScale
      onPress={onPress}
      className={cn(
        'bg-card border-border flex-row items-center gap-3 rounded-xl border px-3.5 py-3',
        selected && 'border-primary bg-primary/5',
      )}
    >
      {leadingIcon ? (
        <View className="bg-secondary h-10 w-10 items-center justify-center rounded-full">
          <Icon name={leadingIcon} size={18} className="text-muted-foreground" />
        </View>
      ) : badge ? (
        <View className="relative">
          <Avatar initials={initials(name)} />
          <View
            className={cn(
              'border-card absolute -bottom-0.5 -right-0.5 h-4 w-4 items-center justify-center rounded-full border',
              badge === 'lent' ? 'bg-primary' : 'bg-expense',
            )}
          >
            <Icon
              name={badge === 'lent' ? 'arrow-up-right' : 'arrow-down-left'}
              size={10}
              className="text-primary-foreground"
            />
          </View>
        </View>
      ) : (
        <Avatar initials={initials(name)} />
      )}

      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-semibold" numberOfLines={1}>
          {name}
        </Text>
        {subtitle ? (
          <Text className="text-muted-foreground text-xs" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View className="shrink-0 flex-row items-center gap-2.5">
        {amountLabel ? (
          <Text className={cn('text-sm font-bold tabular-nums', TONE_CLASS[amountTone])}>
            {amountLabel}
          </Text>
        ) : null}
        <View
          className={cn(
            'h-5 w-5 items-center justify-center rounded-full border',
            selected ? 'bg-primary border-primary' : 'border-border',
          )}
        >
          {selected ? <Icon name="check" size={12} className="text-primary-foreground" /> : null}
        </View>
      </View>
    </PressableScale>
  )
}

/** One contact row with avatar, name, phone/loan count and running balance (F27). */
export function ContactRow({
  contact,
  onPress,
}: {
  contact: ContactBalanceView
  onPress?: () => void
}) {
  const subtitleParts: string[] = []
  if (contact.phone) subtitleParts.push(contact.phone)
  if (contact.openCount > 0) {
    subtitleParts.push(contact.openCount === 1 ? '1 open loan' : `${contact.openCount} open loans`)
  } else if (contact.totalCount > 0) {
    subtitleParts.push(
      contact.totalCount === 1 ? '1 settled loan' : `${contact.totalCount} settled loans`,
    )
  }

  return (
    <ListRow
      title={contact.name}
      subtitle={subtitleParts.join(' · ') || 'No loans yet'}
      leading={<Avatar initials={initials(contact.name)} />}
      onPress={onPress}
      trailing={
        <View className="shrink-0 items-end gap-0.5">
          {contact.balancePrefix ? (
            <Text className="text-muted-foreground text-xs">{contact.balancePrefix}</Text>
          ) : null}
          <Text
            className={cn('font-semibold tabular-nums', TONE_CLASS[contact.tone])}
            numberOfLines={1}
          >
            {contact.balanceLabel}
          </Text>
        </View>
      }
    />
  )
}

/** Bottom sheet to add a new contact or edit an existing one (F27). */
export function ContactEditorSheet({
  open,
  contact,
  onClose,
  onSaved,
}: {
  open: boolean
  contact?: Contact | null
  onClose: () => void
  onSaved?: (id: string, saved: { name: string; phone: string | null }) => void
}) {
  const editor = useContactEditor({
    contact,
    onSaved: (id, saved) => {
      onSaved?.(id, saved)
      onClose()
    },
  })

  useEffect(() => {
    if (open) editor.resetFor(contact)
  }, [open, contact?.id])

  const isEdit = Boolean(contact)

  return (
    <BottomSheet open={open} onClose={onClose} label={isEdit ? 'Edit contact' : 'New contact'}>
      <View className="gap-5">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          {isEdit ? 'Edit contact' : 'Add contact'}
        </Text>

        <View className="gap-4">
          <FormInput
            control={editor.form.control}
            name="name"
            label="Name"
            placeholder="e.g. Rahim, Sarah"
            autoCapitalize="words"
            autoFocus
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => editor.form.setFocus('phone')}
          />
          <FormInput
            control={editor.form.control}
            name="phone"
            label="Phone (optional)"
            placeholder="+880 17XX-XXXXXX"
            keyboardType="phone-pad"
            returnKeyType="done"
            onSubmitEditing={editor.submit}
          />
        </View>

        <FormError message={editor.error} />

        <View className="flex-row gap-3">
          <Button variant="secondary" className="flex-1" onPress={onClose}>
            <Text>Cancel</Text>
          </Button>
          <Button className="flex-1" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>{isEdit ? 'Save' : 'Add'}</Text>
          </Button>
        </View>
      </View>
    </BottomSheet>
  )
}

/** Searchable multi-select sheet for importing phone contacts on Android (F27). */
export function PhoneImportSheet({
  importer,
}: {
  importer: ReturnType<typeof usePhoneContactImport>
}) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return importer.items
    return importer.items.filter(
      (i) => i.name.toLowerCase().includes(q) || (i.phone ?? '').toLowerCase().includes(q),
    )
  }, [importer.items, query])

  return (
    <BottomSheet open={importer.open} onClose={importer.close} label="Import from phone">
      <View className="gap-4">
        <View className="gap-1">
          <Text role="heading" className="text-xl font-semibold tracking-tight">
            Import contacts
          </Text>
          <Text className="text-muted-foreground text-sm">
            Pick people from your phone book. Already-added contacts are marked.
          </Text>
        </View>

        <SearchInput value={query} onChangeText={setQuery} placeholder="Search phone contacts" />

        {importer.loading ? (
          <LoadingBlock />
        ) : importer.error ? (
          <FormError message={importer.error} />
        ) : filtered.length === 0 ? (
          <Text className="text-muted-foreground py-6 text-center text-sm">
            No matching contacts found.
          </Text>
        ) : (
          <ScrollView
            className="max-h-80"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2"
          >
            {filtered.map((item) => {
              const checked = importer.selected.has(item.key)
              return (
                <PressableScale
                  key={item.key}
                  disabled={item.alreadyImported}
                  onPress={() => importer.toggle(item.key)}
                  className={cn(
                    'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                    checked && 'border-primary border',
                    item.alreadyImported && 'opacity-50',
                  )}
                >
                  <Avatar initials={initials(item.name)} />
                  <View className="min-w-0 flex-1">
                    <Text className="font-medium" numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.phone ? (
                      <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                        {item.phone}
                      </Text>
                    ) : null}
                  </View>
                  {item.alreadyImported ? (
                    <Text className="text-muted-foreground text-xs font-medium">Added</Text>
                  ) : (
                    <View
                      className={cn(
                        'border-border h-6 w-6 items-center justify-center rounded-full border',
                        checked && 'bg-primary border-primary',
                      )}
                    >
                      {checked ? (
                        <Icon name="check" size={14} className="text-primary-foreground" />
                      ) : null}
                    </View>
                  )}
                </PressableScale>
              )
            })}
          </ScrollView>
        )}

        <Button
          size="lg"
          disabled={importer.selectedCount === 0}
          loading={importer.isImporting}
          onPress={importer.confirm}
        >
          <Text>
            {importer.selectedCount === 0
              ? 'Select contacts to import'
              : importer.selectedCount === 1
                ? 'Import 1 contact'
                : `Import ${importer.selectedCount} contacts`}
          </Text>
        </Button>
      </View>
    </BottomSheet>
  )
}

/**
 * Shared searchable vertical BottomSheet drawer for picking Spendy contacts — and Android phone
 * contacts directly (saving on pick) — with inline "+ New" contact creation (F27, F28, F53-F55).
 */
export function ContactPickerSheet({
  open,
  onClose,
  contacts,
  mode = 'single',
  title,
  selectedId,
  selectedIds = [],
  onPick,
  onToggle,
}: {
  open: boolean
  onClose: () => void
  contacts: Contact[]
  mode?: 'single' | 'multiple'
  title?: string
  selectedId?: string | null
  selectedIds?: string[]
  onPick?: (contact: PickedContact) => void
  onToggle?: (contact: PickedContact) => void
}) {
  const haptics = useHaptics()
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)

  const phoneContacts = useDevicePhoneContacts(open, { autoRequest: false })
  const ensurePhoneContact = useEnsurePhoneContact()

  useEffect(() => {
    if (!open) {
      setQuery('')
      setCreateOpen(false)
      setSavingKey(null)
      setPickError(null)
    }
  }, [open])

  const liveContacts = useMemo(() => contacts.filter((c) => !c.deleted), [contacts])
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filteredSaved = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return liveContacts
    return liveContacts.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [liveContacts, query])

  const filteredPhone = useMemo(() => {
    if (!phoneContacts.available || phoneContacts.items.length === 0) return []
    const existingPhones = new Set<string>()
    const existingNames = new Set<string>()
    for (const c of liveContacts) {
      const p = normalizePhone(c.phone)
      if (p) existingPhones.add(p)
      else existingNames.add(c.name.trim().toLowerCase())
    }
    const q = query.trim().toLowerCase()
    const seen = new Set<string>()
    const out: { key: string; name: string; phone: string | null }[] = []
    for (const item of phoneContacts.items) {
      const name = item.name.trim()
      if (!name) continue
      const phone = item.phone?.trim() || null
      const normPhone = normalizePhone(phone)
      const dedupeKey = normPhone ? `p:${normPhone}` : `n:${name.toLowerCase()}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const alreadySaved = normPhone
        ? existingPhones.has(normPhone)
        : existingNames.has(name.toLowerCase())
      if (alreadySaved) continue
      if (q && !name.toLowerCase().includes(q) && !(phone ?? '').toLowerCase().includes(q)) {
        continue
      }
      out.push({ key: dedupeKey, name, phone })
    }
    return out
  }, [phoneContacts.available, phoneContacts.items, liveContacts, query])

  const visiblePhone = filteredPhone.slice(0, MAX_PHONE_ROWS)
  const heading = title ?? (mode === 'multiple' ? 'Choose people' : 'Choose person')
  const hasSearch = liveContacts.length > 0 || phoneContacts.available
  const hasAnyResults = filteredSaved.length > 0 || visiblePhone.length > 0

  const handleSelectSaved = (contact: Contact) => {
    haptics.tap()
    const picked: PickedContact = { id: contact.id, name: contact.name, phone: contact.phone }
    if (mode === 'multiple') {
      onToggle?.(picked)
    } else {
      onPick?.(picked)
      onClose()
    }
  }

  const handleSelectPhone = async (item: { key: string; name: string; phone: string | null }) => {
    if (savingKey) return
    setSavingKey(item.key)
    setPickError(null)
    try {
      const ensured = await ensurePhoneContact({ name: item.name, phone: item.phone }, liveContacts)
      haptics.tap()
      if (mode === 'multiple') {
        onToggle?.(ensured)
      } else {
        onPick?.(ensured)
        onClose()
      }
    } catch (err) {
      setPickError(errorMessage(err))
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <>
      <BottomSheet open={open && !createOpen} onClose={onClose} label={heading}>
        <View className="gap-4">
          <View className="flex-row items-center justify-between gap-2">
            <Text role="heading" className="text-xl font-semibold tracking-tight">
              {heading}
            </Text>
            <Button
              size="sm"
              variant="secondary"
              className="gap-1.5"
              onPress={() => setCreateOpen(true)}
            >
              <Icon name="plus" size={16} className="text-foreground" />
              <Text>New</Text>
            </Button>
          </View>

          {hasSearch ? (
            <SearchInput value={query} onChangeText={setQuery} placeholder="Search contacts" />
          ) : null}

          {phoneContacts.available && phoneContacts.needsPermission ? (
            <Button
              variant="secondary"
              size="sm"
              className="gap-2"
              loading={phoneContacts.loading}
              onPress={() => void phoneContacts.requestAndLoad()}
            >
              <Icon name="user-plus" size={16} className="text-foreground" />
              <Text>Load phone contacts</Text>
            </Button>
          ) : null}

          <FormError message={pickError ?? phoneContacts.error} />

          {!hasAnyResults ? (
            phoneContacts.loading && filteredSaved.length === 0 ? (
              <LoadingBlock />
            ) : (
              <View className="items-center gap-3 py-6">
                <Text className="text-muted-foreground text-center text-sm">
                  {query.trim()
                    ? 'No contact matches that search.'
                    : 'Add a person or load from your phone contacts.'}
                </Text>
                <Button className="gap-2" onPress={() => setCreateOpen(true)}>
                  <Icon name="user-plus" size={18} className="text-primary-foreground" />
                  <Text>Add new contact</Text>
                </Button>
              </View>
            )
          ) : (
            <ScrollView
              className="max-h-96"
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2 pb-1"
            >
              {filteredSaved.length > 0 ? (
                <View className="gap-2">
                  {visiblePhone.length > 0 ? (
                    <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                      Saved contacts
                    </Text>
                  ) : null}
                  {filteredSaved.map((contact) => {
                    const active =
                      mode === 'multiple'
                        ? selectedIdSet.has(contact.id)
                        : contact.id === selectedId
                    return (
                      <PressableScale
                        key={contact.id}
                        onPress={() => handleSelectSaved(contact)}
                        className={cn(
                          'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                          active && 'border-primary border',
                        )}
                      >
                        <Avatar initials={initials(contact.name)} />
                        <View className="min-w-0 flex-1">
                          <Text className="font-medium" numberOfLines={1}>
                            {contact.name}
                          </Text>
                          {contact.phone ? (
                            <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                              {contact.phone}
                            </Text>
                          ) : null}
                        </View>
                        {mode === 'multiple' ? (
                          <View
                            className={cn(
                              'border-border h-6 w-6 items-center justify-center rounded-full border',
                              active && 'bg-primary border-primary',
                            )}
                          >
                            {active ? (
                              <Icon name="check" size={14} className="text-primary-foreground" />
                            ) : null}
                          </View>
                        ) : active ? (
                          <Icon name="check" size={18} className="text-link" />
                        ) : null}
                      </PressableScale>
                    )
                  })}
                </View>
              ) : null}

              {visiblePhone.length > 0 ? (
                <View className="gap-2 pt-1">
                  <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                    From your phone
                  </Text>
                  {visiblePhone.map((item) => {
                    const isSaving = savingKey === item.key
                    return (
                      <PressableScale
                        key={item.key}
                        disabled={Boolean(savingKey)}
                        onPress={() => void handleSelectPhone(item)}
                        className={cn(
                          'bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3',
                          isSaving && 'opacity-60',
                        )}
                      >
                        <Avatar initials={initials(item.name)} />
                        <View className="min-w-0 flex-1">
                          <Text className="font-medium" numberOfLines={1}>
                            {item.name}
                          </Text>
                          {item.phone ? (
                            <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                              {item.phone}
                            </Text>
                          ) : null}
                        </View>
                        <Text className="text-link text-xs font-medium">
                          {isSaving ? 'Adding...' : 'Add'}
                        </Text>
                      </PressableScale>
                    )
                  })}
                  {filteredPhone.length > MAX_PHONE_ROWS ? (
                    <Text className="text-muted-foreground pt-1 text-center text-xs">
                      Showing {MAX_PHONE_ROWS} of {filteredPhone.length} phone contacts — search to
                      narrow down
                    </Text>
                  ) : null}
                </View>
              ) : phoneContacts.loading ? (
                <Text className="text-muted-foreground py-2 text-center text-xs">
                  Loading phone contacts...
                </Text>
              ) : null}
            </ScrollView>
          )}

          {mode === 'multiple' ? (
            <Button size="lg" onPress={onClose}>
              <Text>
                {selectedIds.length > 0 ? `Done (${selectedIds.length} selected)` : 'Done'}
              </Text>
            </Button>
          ) : null}
        </View>
      </BottomSheet>

      <ContactEditorSheet
        open={open && createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(newId, saved) => {
          const picked: PickedContact = { id: newId, name: saved.name, phone: saved.phone }
          if (mode === 'multiple') {
            onToggle?.(picked)
          } else {
            onPick?.(picked)
            onClose()
          }
        }}
      />
    </>
  )
}

/**
 * Vertical searchable BottomSheet drawer for picking a raw phone contact (name + number) on
 * Android without saving it as a Spendy loan contact (used by SMS sender setup, F51).
 */
export function PhoneContactPickerSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (contact: { name: string; phone: string }) => void
}) {
  const haptics = useHaptics()
  const [query, setQuery] = useState('')
  const phoneContacts = useDevicePhoneContacts(open, { autoRequest: true })

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const seen = new Set<string>()
    const out: { key: string; name: string; phone: string }[] = []
    for (const item of phoneContacts.items) {
      const name = item.name.trim()
      const phone = item.phone?.trim() ?? ''
      if (!phone) continue
      const normPhone = normalizePhone(phone)
      if (!normPhone || seen.has(normPhone)) continue
      seen.add(normPhone)
      if (q && !name.toLowerCase().includes(q) && !phone.toLowerCase().includes(q)) continue
      out.push({ key: normPhone, name: name || phone, phone })
    }
    return out
  }, [phoneContacts.items, query])

  const visible = filtered.slice(0, MAX_PHONE_ROWS)

  return (
    <BottomSheet open={open} onClose={onClose} label="Pick from contacts">
      <View className="gap-4">
        <Text role="heading" className="text-xl font-semibold tracking-tight">
          Pick from contacts
        </Text>

        <SearchInput value={query} onChangeText={setQuery} placeholder="Search phone contacts" />

        {phoneContacts.loading ? (
          <LoadingBlock />
        ) : phoneContacts.error ? (
          <View className="gap-3">
            <FormError message={phoneContacts.error} />
            <Button
              variant="secondary"
              size="sm"
              onPress={() => void phoneContacts.requestAndLoad()}
            >
              <Text>Try again</Text>
            </Button>
          </View>
        ) : phoneContacts.needsPermission ? (
          <Button
            variant="secondary"
            size="sm"
            className="gap-2"
            onPress={() => void phoneContacts.requestAndLoad()}
          >
            <Icon name="user-plus" size={16} className="text-foreground" />
            <Text>Allow contacts access</Text>
          </Button>
        ) : visible.length === 0 ? (
          <Text className="text-muted-foreground py-6 text-center text-sm">
            {query.trim()
              ? 'No matching phone numbers found.'
              : 'No phone numbers found in contacts.'}
          </Text>
        ) : (
          <ScrollView
            className="max-h-96"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2 pb-1"
          >
            {visible.map((item) => (
              <PressableScale
                key={item.key}
                onPress={() => {
                  haptics.tap()
                  onPick({ name: item.name, phone: item.phone })
                  onClose()
                }}
                className="bg-secondary flex-row items-center gap-3 rounded-lg px-3.5 py-3"
              >
                <AccountMark icon="phone" />
                <View className="min-w-0 flex-1">
                  <Text className="font-medium" numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                    {item.phone}
                  </Text>
                </View>
              </PressableScale>
            ))}
            {filtered.length > MAX_PHONE_ROWS ? (
              <Text className="text-muted-foreground pt-1 text-center text-xs">
                Showing {MAX_PHONE_ROWS} of {filtered.length} contacts — search to narrow down
              </Text>
            ) : null}
          </ScrollView>
        )}
      </View>
    </BottomSheet>
  )
}
