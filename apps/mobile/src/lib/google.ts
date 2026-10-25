import type { GoogleSignInResult } from '@spendy/app'
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin'

import { supabase } from './supabase'

// The *web* OAuth client id: Google issues the ID token for it, and Supabase verifies it.
// The Android client (package name + SHA-1) only needs to exist in Google Cloud.
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID

GoogleSignin.configure({ webClientId })

/** Native account picker, then exchange Google's ID token for a Supabase session. */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!webClientId) throw new Error('Missing EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in apps/mobile/.env')
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })
    const response = await GoogleSignin.signIn()
    if (!isSuccessResponse(response)) return 'cancelled'

    const token = response.data.idToken
    if (!token) throw new Error('Google did not return an ID token')
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token })
    if (error) throw error
    return 'signed-in'
  } catch (error) {
    if (isErrorWithCode(error) && error.code === statusCodes.IN_PROGRESS) return 'cancelled'
    throw error
  }
}

/** Forget the picked account so the next sign-in shows the picker again. */
export async function signOutOfGoogle() {
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut()
}
