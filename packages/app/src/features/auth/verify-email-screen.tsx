import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { ROUTES } from '../../lib/routes'
import { AuthFooter, AuthHeader, FormError, ResendCode } from './components'
import { useVerifyEmailForm } from './hooks'
import { codeInputProps, emailInputProps } from './input-props'

export function VerifyEmailScreen() {
  const { form, submit, isSubmitting, error, hasEmail, resend } = useVerifyEmailForm()
  const email = form.watch('email')

  return (
    <Screen className="justify-center gap-6">
      <AuthHeader
        title="Check your email"
        subtitle={
          hasEmail
            ? `We sent a code to ${email}. Enter it to verify your email.`
            : 'Enter your email and the code we sent you.'
        }
      />
      <View className="gap-4">
        {hasEmail ? null : (
          <FormInput control={form.control} name="email" label="Email" {...emailInputProps} />
        )}
        <FormInput
          control={form.control}
          name="token"
          label="Verification code"
          autoFocus
          onSubmitEditing={submit}
          {...codeInputProps}
        />
      </View>
      <FormError message={error} />
      <Button size="lg" onPress={submit} loading={isSubmitting}>
        <Text>Verify email</Text>
      </Button>
      <ResendCode {...resend} />
      <AuthFooter prompt="Wrong email?" label="Sign up again" href={ROUTES.signUp} />
    </Screen>
  )
}
