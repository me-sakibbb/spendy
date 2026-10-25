'use client'

import { AuthGate } from '@spendy/app'

export default function SignedInLayout({ children }: LayoutProps<'/'>) {
  return <AuthGate allow="ready">{children}</AuthGate>
}
