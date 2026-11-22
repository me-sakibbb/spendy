'use client'

import { AddLoanScreen } from '@spendy/app'
import { Suspense } from 'react'

// New loan reads ?direction= and ?contact= (useSearchParams), which needs a Suspense boundary
// to prerender.
export default function AddLoanPage() {
  return (
    <Suspense>
      <AddLoanScreen />
    </Suspense>
  )
}
