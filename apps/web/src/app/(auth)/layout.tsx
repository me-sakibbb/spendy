'use client'

import { AuthGate } from '@spendy/app'

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return <AuthGate allow="signedOut">{children}</AuthGate>
}
