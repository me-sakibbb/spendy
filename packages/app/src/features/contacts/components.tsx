import { initials } from '@spendy/core'
import {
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
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { Contact } from '../../data/ledger'
import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { useContactEditor, type ContactBalanceView, type usePhoneContactImport } from './hooks'

const TONE_CLASS = {
  income: 'text-income',
  expense: 'text-expense',
  neutral: 'text-muted-foreground',
} as const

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
  onSaved?: (id: string) => void
}) {
  const editor = useContactEditor({
    contact,
    onSaved: (id) => {
      onSaved?.(id)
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
