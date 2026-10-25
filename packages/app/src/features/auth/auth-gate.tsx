import { useEffect, type ReactNode } from 'react'

import { LoadErrorView, SplashView } from '../../components/status-views'
import { useAppRouter } from '../../lib/navigation'
import { STATUS_HOME, useAuthStatus, type AuthStatus } from './status'

type AuthGateProps = { allow: keyof typeof STATUS_HOME; children: ReactNode }

/**
 * Web route-group guard: renders children only in the allowed status and otherwise
 * replaces the URL with that status's home. Android uses Stack.Protected instead.
 */
export function AuthGate({ allow, children }: AuthGateProps) {
  const { status, retry } = useAuthStatus()
  const router = useAppRouter()
  const target = redirectFor(status, allow)

  useEffect(() => {
    if (target) router.replace(target)
  }, [target, router])

  if (status === 'error') return <LoadErrorView onRetry={retry} />
  if (status !== allow) return <SplashView />
  return children
}

function redirectFor(status: AuthStatus, allow: AuthGateProps['allow']) {
  if (status === 'loading' || status === 'error' || status === allow) return null
  return STATUS_HOME[status]
}
