import { RecurringDetailScreen } from '@spendy/app'
import { useLocalSearchParams } from 'expo-router'

export default function RecurringDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RecurringDetailScreen id={id} />
}
