import { adminUserActionSchema } from '@spendy/core'

import { requireAdminApi } from '@/lib/admin/auth'
import { hydrateAdminUsers } from '@/lib/admin/users'

const PERMANENT_BAN_DURATION = '876000h'

type RouteContext = { params: Promise<{ id: string }> }

/** GET /api/admin/users/[id] (F32): fresh detail record for one user. */
export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient } = auth.ctx
  const { id } = await context.params

  try {
    const { data, error } = await adminClient.auth.admin.getUserById(id)
    if (error || !data.user) {
      return Response.json({ error: 'User not found' }, { status: 404 })
    }
    const [user] = await hydrateAdminUsers(adminClient, [data.user])
    return Response.json({ user })
  } catch (err) {
    console.error('admin user detail failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to load user' }, { status: 500 })
  }
}

/**
 * PATCH /api/admin/users/[id] (F32): suspend, reactivate, promote to admin, or demote admin.
 * Guards against self-suspension, self-demotion, and removing the last admin.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient, userId: callerId } = auth.ctx
  const { id } = await context.params

  const rawBody = await request.json().catch(() => null)
  const parsed = adminUserActionSchema.safeParse(rawBody)
  if (!parsed.success) {
    return Response.json({ error: 'Invalid action' }, { status: 400 })
  }

  const { action } = parsed.data

  try {
    const existing = await adminClient.auth.admin.getUserById(id)
    if (existing.error || !existing.data.user) {
      return Response.json({ error: 'User not found' }, { status: 404 })
    }

    if (action === 'suspend') {
      if (id === callerId) {
        return Response.json({ error: 'You cannot suspend your own account' }, { status: 400 })
      }
      const { error } = await adminClient.auth.admin.updateUserById(id, {
        ban_duration: PERMANENT_BAN_DURATION,
      })
      if (error) throw error
    } else if (action === 'reactivate') {
      const { error } = await adminClient.auth.admin.updateUserById(id, {
        ban_duration: 'none',
      })
      if (error) throw error
    } else if (action === 'promote') {
      const { error } = await adminClient
        .from('user_roles')
        .upsert({ user_id: id, role: 'admin' }, { onConflict: 'user_id' })
      if (error) throw error
    } else if (action === 'demote') {
      if (id === callerId) {
        return Response.json({ error: 'You cannot remove your own admin role' }, { status: 400 })
      }
      const { count, error: countError } = await adminClient
        .from('user_roles')
        .select('user_id', { count: 'exact', head: true })
        .eq('role', 'admin')
      if (countError) throw countError
      if ((count ?? 0) <= 1) {
        return Response.json({ error: 'Cannot remove the last admin' }, { status: 400 })
      }
      const { error } = await adminClient
        .from('user_roles')
        .delete()
        .eq('user_id', id)
        .eq('role', 'admin')
      if (error) throw error
    }

    const updated = await adminClient.auth.admin.getUserById(id)
    if (updated.error || !updated.data.user) {
      return Response.json({ error: 'User not found after update' }, { status: 404 })
    }
    const [user] = await hydrateAdminUsers(adminClient, [updated.data.user])
    return Response.json({ user })
  } catch (err) {
    console.error('admin user action failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to update user' }, { status: 500 })
  }
}
