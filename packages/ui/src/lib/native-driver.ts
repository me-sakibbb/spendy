import { Platform } from 'react-native'

/** The native animation driver exists on Android only; web would warn and fall back to JS. */
export const USE_NATIVE_DRIVER = Platform.OS !== 'web'
