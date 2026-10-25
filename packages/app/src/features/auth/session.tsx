import type { Session } from '@spendy/supabase'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { useSupabase } from '../../provider/services'

type SessionState = {
  session: Session | null
  /** True until Supabase reports the stored session (or its absence). */
  isLoading: boolean
  /** Email currently being verified or reset, carried between auth screens. */
  pendingEmail: string
  setPendingEmail: (email: string) => void
  /**
   * Set while a password reset is in progress. Verifying the reset code signs the user in,
   * so routing treats them as signed out until the new password is saved.
   */
  isRecovering: boolean
  setRecovering: (recovering: boolean) => void
}

const SessionContext = createContext<SessionState | null>(null)

function useAuthSubscription() {
  const supabase = useSupabase()
  const [session, setSession] = useState<Session | null>(null)
  const [isLoading, setLoading] = useState(true)

  useEffect(() => {
    // Fires INITIAL_SESSION immediately, then on every sign in, sign out and refresh.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [supabase])

  return { session, isLoading }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuthSubscription()
  const [pendingEmail, setPendingEmail] = useState('')
  const [isRecovering, setRecovering] = useState(false)

  const value = useMemo(
    () => ({ session, isLoading, pendingEmail, setPendingEmail, isRecovering, setRecovering }),
    [session, isLoading, pendingEmail, isRecovering],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const state = useContext(SessionContext)
  if (!state) throw new Error('useSession must be used inside <SpendyProvider>')
  return state
}
