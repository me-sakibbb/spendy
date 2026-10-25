import { Stack } from 'expo-router'

export default function SignedInLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="add" options={{ presentation: 'modal' }} />
    </Stack>
  )
}
