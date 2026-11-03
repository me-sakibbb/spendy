'use client'

import { BudgetsScreen } from '@spendy/app'
import { Suspense } from 'react'

// Budgets reads ?view= (useSearchParams) for its Budgets | Reports switch, which needs a
// Suspense boundary to prerender.
export default function BudgetsPage() {
  return (
    <Suspense>
      <BudgetsScreen />
    </Suspense>
  )
}
