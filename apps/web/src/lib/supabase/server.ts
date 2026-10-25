import type { Database } from '@spendy/supabase'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

import { supabaseEnv } from './env'

/** Per-request server client for route handlers. Create a new one for every request. */
export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient<Database>(supabaseEnv.url, supabaseEnv.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options)
        }
      },
    },
  })
}
