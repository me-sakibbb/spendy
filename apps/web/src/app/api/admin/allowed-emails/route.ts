import {
  adminAddAllowedEmailsSchema,
  adminDeleteAllowedEmailSchema,
  adminToggleAllowlistSchema,
} from '@spendy/core'
import type { User } from '@spendy/supabase'

import { requireAdminApi } from '@/lib/admin/auth'
import type { AdminAllowedEmailRecord, AdminAllowedEmailsResponse } from '@/lib/admin/types'

const MAX_AUTH_PAGES = 10
const AUTH_PAGE_SIZE = 1000

async function listAllAuthUsers(
  adminClient: NonNullable<Awaited<ReturnType<typeof requireAdminApi>>['ctx']>['adminClient'],
): Promise<User[]> {
  const all: User[] = []
  for (let p = 1; p <= MAX_AUTH_PAGES; p++) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page: p,
      perPage: AUTH_PAGE_SIZE,
    })
    if (error) throw error
    all.push(...data.users)
    if (data.users.length < AUTH_PAGE_SIZE) break
  }
  return all
}

/**
 * GET /api/admin/allowed-emails (F32): returns allowlist mode status and all allowed emails
 * enriched with registration status, display name, and admin badge.
 */
export async function GET() {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient } = auth.ctx

  try {
    const [settingsRes, emailsRes, rolesRes, profilesRes, authUsers] = await Promise.all([
      adminClient
        .from('app_settings')
        .select('allowlist_enabled, updated_at')
        .eq('id', 1)
        .maybeSingle(),
      adminClient
        .from('allowed_emails')
        .select('email, note, added_by, created_at')
        .order('created_at', { ascending: false }),
      adminClient.from('user_roles').select('user_id, role'),
      adminClient.from('profiles').select('id, display_name'),
      listAllAuthUsers(adminClient),
    ])

    if (settingsRes.error) throw settingsRes.error
    if (emailsRes.error) throw emailsRes.error
    if (rolesRes.error) throw rolesRes.error
    if (profilesRes.error) throw profilesRes.error

    const adminIds = new Set(rolesRes.data.filter((r) => r.role === 'admin').map((r) => r.user_id))
    const profileMap = new Map(profilesRes.data.map((p) => [p.id, p.display_name]))
    const userByEmail = new Map<string, User>()
    const emailById = new Map<string, string>()

    for (const u of authUsers) {
      if (u.email) {
        const normalized = u.email.trim().toLowerCase()
        userByEmail.set(normalized, u)
        emailById.set(u.id, normalized)
      }
    }

    let registeredCount = 0
    const emails: AdminAllowedEmailRecord[] = emailsRes.data.map((row) => {
      const matchedUser = userByEmail.get(row.email) ?? null
      const registered = Boolean(matchedUser)
      if (registered) registeredCount++
      return {
        email: row.email,
        note: row.note,
        createdAt: row.created_at,
        addedByEmail: row.added_by ? (emailById.get(row.added_by) ?? null) : null,
        registered,
        userId: matchedUser?.id ?? null,
        displayName: matchedUser ? (profileMap.get(matchedUser.id) ?? null) : null,
        isAdmin: matchedUser ? adminIds.has(matchedUser.id) : false,
      }
    })

    const payload: AdminAllowedEmailsResponse = {
      enabled: settingsRes.data?.allowlist_enabled ?? true,
      updatedAt: settingsRes.data?.updated_at ?? null,
      emails,
      summary: {
        total: emails.length,
        registered: registeredCount,
        pending: emails.length - registeredCount,
      },
    }
    return Response.json(payload)
  } catch (err) {
    console.error('admin allowed-emails list failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to load allowed emails' }, { status: 500 })
  }
}

/**
 * POST /api/admin/allowed-emails: adds one or more normalized emails to the allowlist.
 * Existing emails are skipped without error.
 */
export async function POST(request: Request) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient, userId } = auth.ctx

  const body = await request.json().catch(() => null)
  const parsed = adminAddAllowedEmailsSchema.safeParse(body)
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'Invalid email payload'
    return Response.json({ error: msg }, { status: 400 })
  }

  const uniqueEmails = Array.from(new Set(parsed.data.emails))

  try {
    const { data: existing, error: existingErr } = await adminClient
      .from('allowed_emails')
      .select('email')
      .in('email', uniqueEmails)
    if (existingErr) throw existingErr

    const existingSet = new Set(existing.map((r) => r.email))
    const toInsert = uniqueEmails.filter((e) => !existingSet.has(e))

    if (toInsert.length > 0) {
      const { error: insertErr } = await adminClient.from('allowed_emails').insert(
        toInsert.map((email) => ({
          email,
          note: parsed.data.note,
          added_by: userId,
        })),
      )
      if (insertErr) throw insertErr
    }

    return Response.json({
      added: toInsert.length,
      skipped: uniqueEmails.length - toInsert.length,
      emails: toInsert,
    })
  } catch (err) {
    console.error('admin allowed-emails add failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to add allowed emails' }, { status: 500 })
  }
}

/**
 * PATCH /api/admin/allowed-emails: toggles allowlist enforcement on or off globally.
 */
export async function PATCH(request: Request) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient, userId } = auth.ctx

  const body = await request.json().catch(() => null)
  const parsed = adminToggleAllowlistSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ error: 'Invalid toggle payload' }, { status: 400 })
  }

  try {
    const updatedAt = new Date().toISOString()
    const { error } = await adminClient.from('app_settings').upsert(
      {
        id: 1,
        allowlist_enabled: parsed.data.enabled,
        updated_at: updatedAt,
        updated_by: userId,
      },
      { onConflict: 'id' },
    )
    if (error) throw error

    return Response.json({ enabled: parsed.data.enabled, updatedAt })
  } catch (err) {
    console.error('admin allowlist toggle failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to update allowlist setting' }, { status: 500 })
  }
}

/**
 * DELETE /api/admin/allowed-emails: removes an email from the allowlist and revokes active
 * sessions for any matching non-admin user when allowlist mode is enabled.
 */
export async function DELETE(request: Request) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient } = auth.ctx

  const body = await request.json().catch(() => null)
  const parsed = adminDeleteAllowedEmailSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ error: 'Invalid email address' }, { status: 400 })
  }

  try {
    const { error: delErr } = await adminClient
      .from('allowed_emails')
      .delete()
      .eq('email', parsed.data.email)
    if (delErr) throw delErr

    const { data: settings } = await adminClient
      .from('app_settings')
      .select('allowlist_enabled')
      .eq('id', 1)
      .maybeSingle()

    if (settings?.allowlist_enabled ?? true) {
      const { error: revokeErr } = await adminClient.rpc('admin_revoke_sessions_for_email', {
        p_email: parsed.data.email,
      })
      if (revokeErr) {
        console.error('failed to revoke sessions for removed email:', revokeErr.message)
      }
    }

    return Response.json({ ok: true })
  } catch (err) {
    console.error('admin allowed-emails delete failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Failed to remove allowed email' }, { status: 500 })
  }
}
