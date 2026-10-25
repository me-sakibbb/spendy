import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'

const BENEFITS = [
  { title: 'Log in seconds', body: 'Type "Lunch 250 bkash" and it\'s saved. Works offline too.' },
  {
    title: 'Know your daily limit',
    body: 'Your budget turns into one number: safe to spend today.',
  },
  {
    title: 'All your money, one place',
    body: 'Cash, bKash, Nagad, banks and Binance, in BDT and USD.',
  },
] as const

/** First screen for signed-out users. */
export function WelcomeScreen() {
  const router = useAppRouter()

  return (
    <Screen
      className="justify-center gap-8"
      footer={
        <View className="gap-3">
          <Button size="lg" onPress={() => router.push(ROUTES.getStarted)}>
            <Text>Get started</Text>
          </Button>
          <Button variant="ghost" size="lg" onPress={() => router.push(ROUTES.signIn)}>
            <Text>I already have an account</Text>
          </Button>
        </View>
      }
    >
      <View className="gap-3">
        <Text className="text-link text-base font-semibold">Spendy</Text>
        <Text role="heading" className="text-[30px] font-semibold leading-tight tracking-tight">
          What can I still spend today?
        </Text>
        <Text className="text-muted-foreground text-[15px] leading-relaxed">
          Spendy answers that every morning, so overspending stops before it starts.
        </Text>
      </View>

      <SampleHeroCard />

      <View className="gap-4">
        {BENEFITS.map((benefit) => (
          <View key={benefit.title} className="flex-row gap-3">
            <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
              <View className="bg-primary h-2.5 w-2.5 rounded-full" />
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="font-semibold">{benefit.title}</Text>
              <Text className="text-muted-foreground text-sm">{benefit.body}</Text>
            </View>
          </View>
        ))}
      </View>
    </Screen>
  )
}

/** A static preview of the home card (sample numbers, not user data). */
function SampleHeroCard() {
  return (
    <View
      aria-label="Example: 1,240 taka safe to spend today"
      className="bg-hero border-hero-border gap-3 rounded-xl border p-5"
    >
      <Text className="text-hero-muted text-sm font-medium">Safe to spend today</Text>
      <Text className="text-hero-foreground text-[44px] font-bold tabular-nums tracking-tight">
        ৳1,240
      </Text>
      <View className="bg-hero-track h-2 overflow-hidden rounded-full">
        <View className="bg-primary h-2 w-3/5 rounded-full" />
      </View>
      <Text className="text-hero-muted text-sm">৳18,600 left this month · 15 days to go</Text>
    </View>
  )
}
