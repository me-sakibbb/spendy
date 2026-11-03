'use client'

import { AddTransactionScreen } from '@spendy/app'
import { Suspense } from 'react'

// Quick add reads ?category= (useSearchParams), which needs a Suspense boundary to prerender.
export default function AddPage() {
  return (
    <Suspense>
      <AddTransactionScreen />
    </Suspense>
  )
}
