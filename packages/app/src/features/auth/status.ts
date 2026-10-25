import { ROUTES } from '../../lib/routes'
import { useProfile } from '../profile/hooks'
import { useSession } from './session'

/**
 * Where the user is in the auth flow. Both apps route from this:
 * web through <AuthGate>, Android through Stack.Protected guards.
 */
export type AuthStatus = 'loading' | 'error' | 'signedOut' | 'onboarding' | 'ready'

export const STATUS_HOME = {
  signedOut: ROUTES.welcome,
  onboarding: ROUTES.onboarding,
  ready: ROUTES.home,
} as const satisfies Record<Exclude<AuthStatus, 'loading' | 'error'>, string>

export function useAuthStatus(): { status: AuthStatus; retry: () => void } {
  const { session, isLoading, isRecovering } = useSession()
  const profile = useProfile()
  const retry = () => void profile.refetch()

  if (isLoading) return { status: 'loading', retry }
  if (!session || isRecovering) return { status: 'signedOut', retry }
  if (profile.isPending) return { status: 'loading', retry }
  if (profile.isError) return { status: 'error', retry }
  return { status: profile.data.onboarding_completed_at ? 'ready' : 'onboarding', retry }
}
