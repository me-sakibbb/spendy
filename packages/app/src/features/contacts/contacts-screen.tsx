import { Button, Icon, Screen, ScreenHeader, SearchInput, Text } from '@spendy/ui'
import { useMemo, useState } from 'react'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { ContactEditorSheet, ContactRow, PhoneImportSheet } from './components'
import { useContactBalances, usePhoneContactImport } from './hooks'

/** Contacts directory (F27), opened from Settings or Loans. Route /contacts on both apps. */
export function ContactsScreen() {
  const router = useAppRouter()
  const { data, isPending, isError, refetch } = useContactBalances()
  const importer = usePhoneContactImport()
  const [query, setQuery] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)

  const filtered = useMemo(() => {
    const items = data ?? []
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [data, query])

  return (
    <Screen className="gap-5">
      <ScreenHeader
        title="Contacts"
        onBack={() => router.back(ROUTES.settings)}
        action={
          <IconButton icon="plus" label="Add contact" onPress={() => setEditorOpen(true)} />
        }
      />

      {importer.available ? (
        <Button variant="secondary" className="gap-2" onPress={() => void importer.start()}>
          <Icon name="user-plus" size={18} className="text-foreground" />
          <Text>Import from phone</Text>
        </Button>
      ) : null}

      {(data?.length ?? 0) > 0 ? (
        <SearchInput value={query} onChangeText={setQuery} placeholder="Search by name or phone" />
      ) : null}

      {isPending ? (
        <LoadingBlock />
      ) : isError ? (
        <RetryBlock message="Couldn't load your contacts." onRetry={() => void refetch()} />
      ) : filtered.length === 0 ? (
        <View className="border-border items-center gap-3 rounded-xl border border-dashed px-6 py-10">
          <View className="bg-secondary h-14 w-14 items-center justify-center rounded-full">
            <Icon name="users" size={24} className="text-muted-foreground" />
          </View>
          <View className="items-center gap-1">
            <Text className="text-center text-base font-semibold">
              {query.trim() ? 'No matching contacts' : 'No contacts yet'}
            </Text>
            <Text className="text-muted-foreground text-center text-sm">
              {query.trim()
                ? 'Try another name or phone number.'
                : 'Add people you lend to or borrow from to track running balances.'}
            </Text>
          </View>
          {!query.trim() ? (
            <Button className="mt-1 gap-2" onPress={() => setEditorOpen(true)}>
              <Icon name="plus" size={18} className="text-primary-foreground" />
              <Text>Add contact</Text>
            </Button>
          ) : null}
        </View>
      ) : (
        <View className="gap-2.5">
          {filtered.map((contact) => (
            <ContactRow
              key={contact.id}
              contact={contact}
              onPress={() => router.push(ROUTES.contact(contact.id))}
            />
          ))}
        </View>
      )}

      <ContactEditorSheet open={editorOpen} onClose={() => setEditorOpen(false)} />
      {importer.available ? <PhoneImportSheet importer={importer} /> : null}
    </Screen>
  )
}

