'use client'

import { AccountsScreen } from '@spendy/app'
import { Suspense } from 'react'

// Money reads ?view= (useSearchParams) for its Accounts | Loans switch, which needs a
// Suspense boundary to prerender.
export default function MoneyPage() {
  return (
    <Suspense>
      <AccountsScreen />
    </Suspense>
  )
}
