import type { PhoneContact } from '@spendy/app'
import * as Contacts from 'expo-contacts'

/** Requests Android contacts permission and reads name + primary phone number (F27). */
export async function readPhoneContacts(): Promise<PhoneContact[]> {
  const { status } = await Contacts.requestPermissionsAsync()
  if (status !== 'granted') {
    throw new Error('Contacts permission was denied. Enable it in Android settings to import.')
  }
  const { data } = await Contacts.getContactsAsync({
    fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
    sort: Contacts.SortTypes.FirstName,
  })
  return data
    .map((c) => ({
      name: (c.name ?? '').trim(),
      phone: c.phoneNumbers?.[0]?.number?.trim() || null,
    }))
    .filter((c) => c.name.length > 0)
}

