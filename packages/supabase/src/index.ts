import {
  createClient,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js'

import type { Database, Tables } from './database.types'

export type { Database, Tables }
export { isAuthError } from '@supabase/supabase-js'
export type { AuthError, Session, SupportedStorage, User } from '@supabase/supabase-js'

/**
 * Typed Supabase client factory. Each app passes its own URL/key (from its env)
 * and platform auth storage. Only the anon key belongs on clients; RLS enforces access.
 */
export function createSpendyClient(
  url: string,
  anonKey: string,
  options?: SupabaseClientOptions<'public'>,
) {
  return createClient<Database>(url, anonKey, options)
}

/** Any typed client: supabase-js on Android, @supabase/ssr's cookie client on web. */
export type SpendyClient = SupabaseClient<Database>
