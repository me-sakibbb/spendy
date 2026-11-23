import { EditRecurringScreen } from '@spendy/app'
import { useLocalSearchParams } from 'expo-router'

export default function EditRecurringRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <EditRecurringScreen id={id} />
}
