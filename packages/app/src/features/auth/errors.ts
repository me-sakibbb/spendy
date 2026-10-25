import { isAuthError } from '@spendy/supabase'

// Codes from https://supabase.com/docs/guides/auth/debugging/error-codes
const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  user_already_exists: 'An account with this email already exists. Sign in instead.',
  email_exists: 'An account with this email already exists. Sign in instead.',
  weak_password: 'Choose a stronger password.',
  same_password: 'Choose a password different from your current one.',
  otp_expired: 'That code is wrong or has expired. Request a new one.',
  over_email_send_rate_limit: 'Too many emails sent. Wait a minute and try again.',
  over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
  signup_disabled: 'New sign-ups are turned off right now.',
  user_banned: 'This account is suspended. Contact support.',
}

const FALLBACK = 'Something went wrong. Check your connection and try again.'

/** A user-facing message for any error from an auth or profile call. */
export function errorMessage(error: unknown): string {
  if (isAuthError(error)) {
    if (error.code && MESSAGES[error.code]) return MESSAGES[error.code] as string
    // Network failures surface as AuthRetryableFetchError with no code.
    if (error.name === 'AuthRetryableFetchError') return FALLBACK
    return error.message || FALLBACK
  }
  return FALLBACK
}

export function hasErrorCode(error: unknown, code: string) {
  return isAuthError(error) && error.code === code
}
