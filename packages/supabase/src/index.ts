import { createClient, type SupabaseClientOptions } from '@supabase/supabase-js'

import type { Database } from './database.types'

export type { Database }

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

export type SpendyClient = ReturnType<typeof createSpendyClient>
