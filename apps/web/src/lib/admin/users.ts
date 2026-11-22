import type { SpendyClient, User } from '@spendy/supabase'

import type { AdminUserRecord, AdminUserStats, AdminUserStatus } from '@/lib/admin/types'

const EMPTY_STATS: AdminUserStats = {
  accounts: 0,
  transactions: 0,
  budgets: 0,
  loans: 0,
  contacts: 0,
}

export function deriveUserStatus(user: User): AdminUserStatus {
  if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) {
    return 'suspended'
  }
  if (!user.email_confirmed_at) {
    return 'unverified'
  }
  return 'active'
}

export function extractProviders(user: User): string[] {
  const appMeta = user.app_metadata as { providers?: unknown; provider?: unknown } | undefined
  if (Array.isArray(appMeta?.providers)) {
    return appMeta.providers.filter((p): p is string => typeof p === 'string')
  }
  if (typeof appMeta?.provider === 'string') {
    return [appMeta.provider]
  }
  return []
}

/** Hydrates one or many Auth users with their profile, role and live row counts. */
export async function hydrateAdminUsers(
  adminClient: SpendyClient,
  authUsers: User[],
): Promise<AdminUserRecord[]> {
  if (authUsers.length === 0) return []
  const ids = authUsers.map((u) => u.id)

  const [profilesRes, rolesRes, statsRes] = await Promise.all([
    adminClient
      .from('profiles')
      .select(
        'id, display_name, display_currency, theme, cloud_ai_enabled, onboarding_completed_at',
      )
      .in('id', ids),
    adminClient.from('user_roles').select('user_id, role').in('user_id', ids),
    adminClient.rpc('admin_user_stats', { p_user_ids: ids }),
  ])

  if (profilesRes.error) throw profilesRes.error
  if (rolesRes.error) throw rolesRes.error
  if (statsRes.error) throw statsRes.error

  const profileById = new Map(profilesRes.data.map((p) => [p.id, p]))
  const adminIds = new Set(rolesRes.data.filter((r) => r.role === 'admin').map((r) => r.user_id))
  const statsById = new Map<string, AdminUserStats>(
    statsRes.data.map((s) => [
      s.user_id,
      {
        accounts: Number(s.accounts_count),
        transactions: Number(s.transactions_count),
        budgets: Number(s.budgets_count),
        loans: Number(s.loans_count),
        contacts: Number(s.contacts_count),
      },
    ]),
  )

  return authUsers.map((u) => {
    const profile = profileById.get(u.id)
    return {
      id: u.id,
      email: u.email ?? null,
      displayName: profile?.display_name ?? null,
      role: adminIds.has(u.id) ? 'admin' : 'user',
      status: deriveUserStatus(u),
      emailConfirmedAt: u.email_confirmed_at ?? null,
      bannedUntil: u.banned_until ?? null,
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      onboardingCompletedAt: profile?.onboarding_completed_at ?? null,
      displayCurrency: profile?.display_currency ?? null,
      theme: profile?.theme ?? null,
      cloudAiEnabled: profile?.cloud_ai_enabled ?? null,
      providers: extractProviders(u),
      stats: statsById.get(u.id) ?? EMPTY_STATS,
    }
  })
}
