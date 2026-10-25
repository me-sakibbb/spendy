import { Button, GoogleLogo, Text } from '@spendy/ui'
import { View } from 'react-native'

import { TextLink } from '../../components/text-link'

export function AuthHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View className="gap-2">
      <Text className="text-link text-base font-semibold">Spendy</Text>
      <Text role="heading" className="text-[26px] font-semibold leading-tight tracking-tight">
        {title}
      </Text>
      <Text className="text-muted-foreground text-[15px] leading-relaxed">{subtitle}</Text>
    </View>
  )
}

export function GoogleButton({ onPress, loading }: { onPress: () => void; loading: boolean }) {
  return (
    <Button variant="outline" size="lg" className="gap-3" onPress={onPress} loading={loading}>
      <GoogleLogo />
      <Text>Continue with Google</Text>
    </Button>
  )
}

export function OrDivider() {
  return (
    <View className="flex-row items-center gap-3">
      <View className="bg-border h-px flex-1" />
      <Text className="text-muted-foreground text-sm">or</Text>
      <View className="bg-border h-px flex-1" />
    </View>
  )
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <View role="alert" className="border-destructive rounded-md border px-4 py-3">
      <Text className="text-destructive text-sm">{message}</Text>
    </View>
  )
}

export function AuthFooter({
  prompt,
  label,
  href,
}: {
  prompt: string
  label: string
  href: string
}) {
  return (
    <Text className="text-muted-foreground text-center">
      {prompt} <TextLink href={href}>{label}</TextLink>
    </Text>
  )
}

/** "Resend code" with its cooldown and result, shared by the two code screens. */
export function ResendCode({
  resend,
  isResending,
  secondsLeft,
  sent,
  error,
}: {
  resend: () => void
  isResending: boolean
  secondsLeft: number
  sent: boolean
  error: string | null
}) {
  const waiting = secondsLeft > 0
  return (
    <View className="items-center gap-1">
      <Button variant="ghost" onPress={resend} disabled={waiting} loading={isResending}>
        <Text>{waiting ? `Resend code in ${secondsLeft}s` : 'Resend code'}</Text>
      </Button>
      {error ? (
        <Text className="text-destructive text-sm">{error}</Text>
      ) : sent ? (
        <Text className="text-muted-foreground text-sm">A new code is on its way.</Text>
      ) : null}
    </View>
  )
}
