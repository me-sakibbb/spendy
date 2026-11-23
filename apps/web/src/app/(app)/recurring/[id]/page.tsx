'use client'

import { RecurringDetailScreen } from '@spendy/app'
import { useParams } from 'next/navigation'

export default function RecurringDetailPage() {
  const { id } = useParams<{ id: string }>()
  return <RecurringDetailScreen id={id} />
}
