import type { Database, SpendyClient } from '@spendy/supabase'
import { createBrowserClient } from '@supabase/ssr'

import { supabaseEnv } from './env'

/** Browser client; the session lives in cookies so proxy.ts and route handlers can read it. */
export function createClient(): SpendyClient {
  return createBrowserClient<Database>(supabaseEnv.url, supabaseEnv.anonKey)
}
