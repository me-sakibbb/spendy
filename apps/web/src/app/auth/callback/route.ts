import { ROUTES } from '@spendy/app/routes'
import { NextResponse, type NextRequest } from 'next/server'

import { createClient } from '@/lib/supabase/server'

function isNotAllowedMessage(text: string | null | undefined): boolean {
  if (!text) return false
  const lower = text.toLowerCase()
  return lower.includes('not authorized') || lower.includes('allowlist')
}

/** Google OAuth return: trade the PKCE code for a session cookie, then go home. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  const oauthError =
    request.nextUrl.searchParams.get('error_description') ??
    request.nextUrl.searchParams.get('error')
  const url = request.nextUrl.clone()
  url.search = ''

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      url.pathname = ROUTES.home
      return NextResponse.redirect(url)
    }
    url.pathname = ROUTES.signIn
    url.searchParams.set('reason', isNotAllowedMessage(error.message) ? 'not_allowed' : 'oauth')
    return NextResponse.redirect(url)
  }

  url.pathname = ROUTES.signIn
  if (oauthError) {
    url.searchParams.set('reason', isNotAllowedMessage(oauthError) ? 'not_allowed' : 'oauth')
  }
  return NextResponse.redirect(url)
}
