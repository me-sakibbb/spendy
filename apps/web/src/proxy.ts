import { ROUTES } from '@spendy/app/routes'
import type { Database } from '@spendy/supabase'
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import { supabaseEnv } from './lib/supabase/env'

/** Only for signed-out users; signed-in users are sent home. */
const SIGNED_OUT_ONLY: string[] = [
  ROUTES.welcome,
  ROUTES.getStarted,
  ROUTES.signIn,
  ROUTES.signUp,
  ROUTES.verifyEmail,
  ROUTES.forgotPassword,
]
/** Open to everyone: the reset code signs the user in mid-flow, and the OAuth return. */
const PUBLIC: string[] = [ROUTES.resetPassword, '/auth/callback']

/**
 * Refreshes the Supabase session cookie on every navigation and makes the optimistic
 * signed-in/out redirect on the server. Onboarding state is routed client-side by <AuthGate>;
 * RLS is the real access control.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(supabaseEnv.url, supabaseEnv.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options)
        }
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value)
      },
    },
  })

  // Verifies the JWT (and refreshes it when expired). Must run before any response is built.
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)
  const { pathname } = request.nextUrl

  if (PUBLIC.includes(pathname)) return response
  if (signedIn && SIGNED_OUT_ONLY.includes(pathname)) {
    return redirect(request, response, ROUTES.home)
  }
  if (!signedIn && !SIGNED_OUT_ONLY.includes(pathname)) {
    return redirect(request, response, ROUTES.welcome)
  }
  if (
    (pathname === ROUTES.admin || pathname.startsWith(`${ROUTES.admin}/`)) &&
    data?.claims?.app_role !== 'admin'
  ) {
    return redirect(request, response, ROUTES.home)
  }
  return response
}

/** Redirect while keeping any refreshed auth cookies. */
function redirect(request: NextRequest, from: NextResponse, pathname: string) {
  const url = request.nextUrl.clone()
  url.pathname = pathname
  url.search = ''
  const to = NextResponse.redirect(url)
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie)
  return to
}

export const config = {
  // Skip static assets, images and PWA files, and /api: route handlers check the bearer token
  // themselves (Android sends no cookie), so they must never be redirected to /welcome.
  matcher: [
    '/((?!api/|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)',
  ],
}
