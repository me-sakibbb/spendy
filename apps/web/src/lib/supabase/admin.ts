import { createSpendyClient } from '@spendy/supabase'

import { supabaseEnv } from './env'

/**
 * Server-only Supabase client using the service role key (bypasses RLS, can call auth.admin).
 * Never import this module from a `'use client'` file.
 */
export function createAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceRoleKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY in server environment')
  }

  return createSpendyClient(supabaseEnv.url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}
