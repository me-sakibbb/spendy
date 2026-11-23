'use client'

import { EditRecurringScreen } from '@spendy/app'
import { useParams } from 'next/navigation'

export default function EditRecurringPage() {
  const { id } = useParams<{ id: string }>()
  return <EditRecurringScreen id={id} />
}
