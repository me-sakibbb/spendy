import { ROUTES } from '@spendy/app/routes'
import { NextResponse, type NextRequest } from 'next/server'

import { createClient } from '@/lib/supabase/server'

/** Google OAuth return: trade the PKCE code for a session cookie, then go home. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  const url = request.nextUrl.clone()
  url.search = ''

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      url.pathname = ROUTES.home
      return NextResponse.redirect(url)
    }
  }

  url.pathname = ROUTES.signIn
  return NextResponse.redirect(url)
}
