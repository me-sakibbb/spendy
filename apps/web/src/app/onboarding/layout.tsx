'use client'

import { AuthGate } from '@spendy/app'

export default function OnboardingLayout({ children }: LayoutProps<'/onboarding'>) {
  return <AuthGate allow="onboarding">{children}</AuthGate>
}
