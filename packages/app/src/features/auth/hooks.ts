import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  verifyEmailSchema,
} from '@spendy/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useFormAction } from '../../lib/use-zod-form'
import { useServices, useSupabase } from '../../provider/services'
import { errorMessage, hasErrorCode } from './errors'
import { useSession } from './session'

/** Seconds a user waits before asking for another email code. */
const RESEND_COOLDOWN_S = 60

function useCooldown() {
  const [secondsLeft, setSecondsLeft] = useState(0)

  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [secondsLeft])

  return { secondsLeft, start: () => setSecondsLeft(RESEND_COOLDOWN_S) }
}

/** Resends a sign-up or password-reset code, with a cooldown between sends. */
function useResendCode(kind: 'signup' | 'recovery', getEmail: () => string) {
  const supabase = useSupabase()
  const cooldown = useCooldown()
  const mutation = useMutation({
    mutationFn: async () => {
      const email = getEmail()
      const { error } =
        kind === 'signup'
          ? await supabase.auth.resend({ type: 'signup', email })
          : await supabase.auth.resetPasswordForEmail(email)
      if (error) throw error
    },
    onSuccess: cooldown.start,
  })

  return {
    resend: () => mutation.mutate(),
    isResending: mutation.isPending,
    secondsLeft: cooldown.secondsLeft,
    sent: mutation.isSuccess,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export function useSignInForm() {
  const supabase = useSupabase()
  const router = useAppRouter()
  const { setPendingEmail } = useSession()

  const { form, submit, isSubmitting, error } = useFormAction(
    signInSchema,
    { email: '', password: '' },
    async ({ email, password }) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (hasErrorCode(error, 'email_not_confirmed')) {
        // Send a fresh code and continue where sign-up left off.
        await supabase.auth.resend({ type: 'signup', email })
        setPendingEmail(email)
        router.push(ROUTES.verifyEmail)
        return
      }
      if (error) throw error
      // On success the session changes and routing moves on by itself.
    },
  )

  return { form, submit, isSubmitting, error: error ? errorMessage(error) : null }
}

export function useSignUpForm() {
  const supabase = useSupabase()
  const router = useAppRouter()
  const { setPendingEmail } = useSession()

  const { form, submit, isSubmitting, error } = useFormAction(
    signUpSchema,
    { email: '', password: '' },
    async ({ email, password }) => {
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) throw error
      // With "Confirm email" off Supabase signs in right away and routing moves on.
      if (data.session) return
      setPendingEmail(email)
      router.push(ROUTES.verifyEmail)
    },
  )

  return { form, submit, isSubmitting, error: error ? errorMessage(error) : null }
}

export function useVerifyEmailForm() {
  const supabase = useSupabase()
  const { pendingEmail } = useSession()

  const { form, submit, isSubmitting, error } = useFormAction(
    verifyEmailSchema,
    { email: pendingEmail, token: '' },
    async ({ email, token }) => {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'signup' })
      if (error) throw error
    },
  )
  const resend = useResendCode('signup', () => form.getValues('email'))

  return {
    form,
    submit,
    isSubmitting,
    error: error ? errorMessage(error) : null,
    hasEmail: Boolean(pendingEmail),
    resend,
  }
}

export function useForgotPasswordForm() {
  const supabase = useSupabase()
  const router = useAppRouter()
  const { pendingEmail, setPendingEmail } = useSession()

  const { form, submit, isSubmitting, error } = useFormAction(
    forgotPasswordSchema,
    { email: pendingEmail },
    async ({ email }) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email)
      if (error) throw error
      setPendingEmail(email)
      router.push(ROUTES.resetPassword)
    },
  )

  return { form, submit, isSubmitting, error: error ? errorMessage(error) : null }
}

export function useResetPasswordForm() {
  const supabase = useSupabase()
  const { pendingEmail, setRecovering } = useSession()

  // Leaving the screen ends the reset; a verified user then continues as signed in.
  useEffect(() => () => setRecovering(false), [setRecovering])

  const { form, submit, isSubmitting, error } = useFormAction(
    resetPasswordSchema,
    { email: pendingEmail, token: '', password: '' },
    async ({ email, token, password }) => {
      setRecovering(true)
      // The code is single-use: skip it when a previous attempt already verified it.
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' })
        if (error) {
          setRecovering(false)
          throw error
        }
      }
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      setRecovering(false)
    },
  )
  const resend = useResendCode('recovery', () => form.getValues('email'))

  return { form, submit, isSubmitting, error: error ? errorMessage(error) : null, resend }
}

export function useGoogleSignIn() {
  const { signInWithGoogle } = useServices()
  const mutation = useMutation({ mutationFn: signInWithGoogle })

  return {
    signIn: () => mutation.mutate(),
    // Stay busy while the browser leaves for Google.
    isPending: mutation.isPending || mutation.data === 'redirecting',
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export function useSignOut() {
  const { supabase, onSignOut } = useServices()
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: async () => {
      await onSignOut?.()
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    },
    onSuccess: () => queryClient.clear(),
  })

  return { signOut: () => mutation.mutate(), isPending: mutation.isPending }
}
