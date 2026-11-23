'use client'

import { SignInScreen } from '@spendy/app'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'

const REASON_MESSAGES: Record<string, string> = {
  not_allowed: 'This email is not authorized to use Spendy. Ask an admin to add your email.',
  oauth: 'Could not complete Google sign-in. Please try again.',
}

function SignInWithReason() {
  const params = useSearchParams()
  const reason = params.get('reason')
  const initialError = reason ? (REASON_MESSAGES[reason] ?? null) : null
  return <SignInScreen initialError={initialError} />
}

export default function SignInPage() {
  return (
    <Suspense fallback={<SignInScreen />}>
      <SignInWithReason />
    </Suspense>
  )
}
