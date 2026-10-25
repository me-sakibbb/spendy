import type { SupportedStorage } from '@spendy/supabase'
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import Storage from 'expo-sqlite/kv-store'

/**
 * Supabase session storage. A session is larger than SecureStore's ~2KB limit, so each value
 * is AES-GCM encrypted with a 256-bit key kept in SecureStore (Android Keystore), and only
 * the ciphertext is written to SQLite.
 */

const KEY_PREFIX = 'spendy.auth-key.'
const DATA_PREFIX = 'spendy.auth.'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// SecureStore keys may only contain alphanumerics, ".", "-" and "_".
const secureKeyFor = (key: string) => KEY_PREFIX + key.replace(/[^\w.-]/g, '_')

async function readKey(key: string) {
  const encoded = await SecureStore.getItemAsync(secureKeyFor(key))
  return encoded ? AESEncryptionKey.import(encoded, 'base64') : null
}

export const encryptedStorage: SupportedStorage = {
  async getItem(key) {
    const [aesKey, sealed] = await Promise.all([
      readKey(key),
      Storage.getItemAsync(DATA_PREFIX + key),
    ])
    if (!aesKey || !sealed) return null
    try {
      const bytes = await aesDecryptAsync(AESSealedData.fromCombined(sealed), aesKey)
      return decoder.decode(bytes)
    } catch {
      // Key and data out of sync (e.g. restored backup): treat as signed out.
      return null
    }
  },

  async setItem(key, value) {
    // Key and ciphertext are replaced together; a mismatch reads back as signed out.
    const aesKey = await AESEncryptionKey.generate()
    const sealed = await aesEncryptAsync(encoder.encode(value), aesKey)
    await SecureStore.setItemAsync(secureKeyFor(key), await aesKey.encoded('base64'))
    await Storage.setItemAsync(DATA_PREFIX + key, await sealed.combined('base64'))
  },

  async removeItem(key) {
    await Promise.all([
      SecureStore.deleteItemAsync(secureKeyFor(key)),
      Storage.removeItemAsync(DATA_PREFIX + key),
    ])
  },
}
