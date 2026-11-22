import { adminSupportActionSchema } from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { requireAdminApi } from '@/lib/admin/auth'
import { supabaseEnv } from '@/lib/supabase/env'

type RouteContext = { params: Promise<{ id: string }> }

/**
 * POST /api/admin/users/[id]/support (F32): triggers email verification resend or password
 * reset code email for the selected user.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error
  const { adminClient } = auth.ctx
  const { id } = await context.params

  const rawBody = await request.json().catch(() => null)
  const parsed = adminSupportActionSchema.safeParse(rawBody)
  if (!parsed.success) {
    return Response.json({ error: 'Invalid support action' }, { status: 400 })
  }

  try {
    const { data, error } = await adminClient.auth.admin.getUserById(id)
    if (error || !data.user) {
      return Response.json({ error: 'User not found' }, { status: 404 })
    }

    const email = data.user.email
    if (!email) {
      return Response.json({ error: 'User has no email address' }, { status: 400 })
    }

    const publicAuthClient = createSpendyClient(supabaseEnv.url, supabaseEnv.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })

    if (parsed.data.action === 'resend_verification') {
      if (data.user.email_confirmed_at) {
        return Response.json({ error: 'Email is already verified' }, { status: 400 })
      }
      const { error: resendError } = await publicAuthClient.auth.resend({
        type: 'signup',
        email,
      })
      if (resendError) {
        return Response.json({ error: resendError.message }, { status: 400 })
      }
      return Response.json({ ok: true, message: `Verification code sent to ${email}` })
    }

    const { error: resetError } = await publicAuthClient.auth.resetPasswordForEmail(email)
    if (resetError) {
      return Response.json({ error: resetError.message }, { status: 400 })
    }
    return Response.json({ ok: true, message: `Password reset code sent to ${email}` })
  } catch (err) {
    console.error('admin support action failed:', err instanceof Error ? err.message : err)
    return Response.json({ error: 'Support action failed' }, { status: 500 })
  }
}
