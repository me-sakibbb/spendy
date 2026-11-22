import type { SpendyClient } from '@spendy/supabase'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export type AdminContext = {
  userId: string
  email: string | null
  adminClient: SpendyClient
}

type AdminCheckResult =
  { ok: true; ctx: AdminContext } | { ok: false; status: 401 | 403 | 500; error: string }

/**
 * Verifies that the current request belongs to an active admin user (F3, F32).
 * Checks both the verified JWT `app_role` claim AND a live service-role lookup in `user_roles`
 * so revoking admin takes effect immediately without waiting for JWT expiry.
 */
export async function verifyAdmin(): Promise<AdminCheckResult> {
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  const userId = typeof claims?.sub === 'string' ? claims.sub : null

  if (claimsError || !userId) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }

  if (claims?.app_role !== 'admin') {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  let adminClient: SpendyClient
  try {
    adminClient = createAdminClient()
  } catch (err) {
    console.error('Admin client unavailable:', err instanceof Error ? err.message : err)
    return { ok: false, status: 500, error: 'Admin service is not configured' }
  }

  const [roleRes, authUserRes] = await Promise.all([
    adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .eq('role', 'admin')
      .maybeSingle(),
    adminClient.auth.admin.getUserById(userId),
  ])

  if (roleRes.error || !roleRes.data) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const bannedUntil = authUserRes.data.user?.banned_until
  if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
    return { ok: false, status: 403, error: 'Account is suspended' }
  }

  return {
    ok: true,
    ctx: {
      userId,
      email: authUserRes.data.user?.email ?? null,
      adminClient,
    },
  }
}

/** Convenience wrapper for `/api/admin/*` route handlers. */
export async function requireAdminApi(): Promise<
  { ctx: AdminContext; error?: never } | { ctx?: never; error: Response }
> {
  const result = await verifyAdmin()
  if (!result.ok) {
    return { error: Response.json({ error: result.error }, { status: result.status }) }
  }
  return { ctx: result.ctx }
}
