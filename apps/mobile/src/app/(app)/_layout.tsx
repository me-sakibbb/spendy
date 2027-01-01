import { NfcTapHost } from '@spendy/app'
import { Stack } from 'expo-router'

export const unstable_settings = { anchor: '(tabs)' }

export default function SignedInLayout() {
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="budgets/add" options={{ presentation: 'modal' }} />
      </Stack>
      <NfcTapHost />
    </>
  )
}
