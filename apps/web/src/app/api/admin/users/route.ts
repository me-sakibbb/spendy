import type { User } from '@spendy/supabase'

import { requireAdminApi } from '@/lib/admin/auth'
import type { AdminUsersResponse } from '@/lib/admin/types'
import { deriveUserStatus, hydrateAdminUsers } from '@/lib/admin/users'

const MAX_AUTH_PAGES = 10
const AUTH_PAGE_SIZE = 1000

/**
 * GET /api/admin/users (F32): lists users with search, role/status filters, pagination,
 * per-user counts and overall summary metrics.
 */
export async function GET(request: Request) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient, userId } = auth.ctx

  const url = new URL(request.url)
  const query = (url.searchParams.get('q') ?? '').trim().toLowerCase()
  const roleFilter = url.searchParams.get('role') ?? 'all'
  const statusFilter = url.searchParams.get('status') ?? 'all'
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
  const perPage = Math.min(100, Math.max(5, Number(url.searchParams.get('perPage') ?? '25') || 25))

  try {
    const allAuthUsers: User[] = []
    for (let p = 1; p <= MAX_AUTH_PAGES; p++) {
      const { data, error } = await adminClient.auth.admin.listUsers({
        page: p,
        perPage: AUTH_PAGE_SIZE,
      })
      if (error) throw error
      allAuthUsers.push(...data.users)
      if (data.users.length < AUTH_PAGE_SIZE) break
    }

    const [profilesRes, rolesRes] = await Promise.all([
      adminClient.from('profiles').select('id, display_name, onboarding_completed_at'),
      adminClient.from('user_roles').select('user_id, role'),
    ])
    if (profilesRes.error) throw profilesRes.error
    if (rolesRes.error) throw rolesRes.error

    const profileMap = new Map(profilesRes.data.map((p) => [p.id, p]))
    const adminIds = new Set(rolesRes.data.filter((r) => r.role === 'admin').map((r) => r.user_id))

    let suspendedCount = 0
    let onboardedCount = 0
    for (const u of allAuthUsers) {
      if (deriveUserStatus(u) === 'suspended') suspendedCount++
      if (profileMap.get(u.id)?.onboarding_completed_at) onboardedCount++
    }

    // Sort newest first, then apply search & filters.
    const sorted = [...allAuthUsers].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    )

    const filtered = sorted.filter((u) => {
      const isAdmin = adminIds.has(u.id)
      const status = deriveUserStatus(u)
      if (roleFilter === 'admin' && !isAdmin) return false
      if (roleFilter === 'user' && isAdmin) return false
      if (statusFilter !== 'all' && status !== statusFilter) return false

      if (query) {
        const email = (u.email ?? '').toLowerCase()
        const name = (profileMap.get(u.id)?.display_name ?? '').toLowerCase()
        if (
          !email.includes(query) &&
          !name.includes(query) &&
          !u.id.toLowerCase().includes(query)
        ) {
          return false
        }
      }
      return true
    })

    const offset = (page - 1) * perPage
    const slice = filtered.slice(offset, offset + perPage)
    const users = await hydrateAdminUsers(adminClient, slice)

    const payload: AdminUsersResponse = {
      users,
      total: filtered.length,
      page,
      perPage,
      currentUserId: userId,
      summary: {
        total: allAuthUsers.length,
        admins: adminIds.size,
        suspended: suspendedCount,
        onboarded: onboardedCount,
      },
    }
    return Response.json(payload)
  } catch (err) {
    console.error('admin users list failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to load users' }, { status: 500 })
  }
}
