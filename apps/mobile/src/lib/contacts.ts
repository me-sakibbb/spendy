import type { PhoneContact } from '@spendy/app'
import {
  Contact,
  ContactField,
  ContactsSortOrder,
  getPermissionsAsync,
  requestPermissionsAsync,
} from 'expo-contacts'

/** Checks whether Android contacts permission is already granted without prompting (F27). */
export async function hasPhoneContactsPermission(): Promise<boolean> {
  const { status } = await getPermissionsAsync()
  return status === 'granted'
}

/** Requests Android contacts permission and reads name + primary phone number (F27). */
export async function readPhoneContacts(): Promise<PhoneContact[]> {
  const { status } = await requestPermissionsAsync()
  if (status !== 'granted') {
    throw new Error('Contacts permission was denied. Enable it in Android settings to import.')
  }
  const data = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.PHONES], {
    sortOrder: ContactsSortOrder.GivenName,
  })
  return data
    .map((c) => ({
      name: (c.fullName ?? '').trim(),
      phone: c.phones?.find((p) => p.number?.trim())?.number?.trim() || null,
    }))
    .filter((c) => c.name.length > 0)
}
