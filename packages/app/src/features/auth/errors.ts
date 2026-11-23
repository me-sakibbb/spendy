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

/** An Error whose message was written specifically to show to the user. */
export class UserError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserError'
  }
}

/**
 * SQLSTATEs our RPCs raise with messages written for users (see supabase/migrations):
 * 22023 invalid input (e.g. "Account is archived"), 55000 not ready (e.g. no exchange rate yet).
 */
const USER_FACING_DB_CODES = new Set(['22023', '55000'])

function isDbError(error: unknown): error is { code: string; message: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    'message' in error &&
    'details' in error
  )
}

/** A user-facing message for any error from an auth, profile or data call. */
export function errorMessage(error: unknown): string {
  if (error instanceof UserError) return error.message
  if (isAuthError(error)) {
    if (error.code && MESSAGES[error.code]) return MESSAGES[error.code] as string
    // Network failures surface as AuthRetryableFetchError with no code.
    if (error.name === 'AuthRetryableFetchError') return FALLBACK
    return error.message || FALLBACK
  }
  if (isDbError(error) && USER_FACING_DB_CODES.has(error.code)) return `${error.message}.`
  return FALLBACK
}

export function hasErrorCode(error: unknown, code: string) {
  return isAuthError(error) && error.code === code
}
