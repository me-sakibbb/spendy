import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { ROUTES } from '../../lib/routes'
import { AuthFooter, AuthHeader, FormError, ResendCode } from './components'
import { useResetPasswordForm } from './hooks'
import { codeInputProps, emailInputProps, newPasswordProps } from './input-props'

export function ResetPasswordScreen() {
  const { form, submit, isSubmitting, error, resend } = useResetPasswordForm()

  return (
    <Screen className="justify-center gap-6">
      <AuthHeader
        title="Set a new password"
        subtitle="Enter the code from your email and choose a new password."
      />
      <View className="gap-4">
        <FormInput control={form.control} name="email" label="Email" {...emailInputProps} />
        <FormInput control={form.control} name="token" label="Reset code" {...codeInputProps} />
        <FormInput
          control={form.control}
          name="password"
          label="New password"
          hint="At least 8 characters"
          onSubmitEditing={submit}
          {...newPasswordProps}
        />
      </View>
      <FormError message={error} />
      <Button size="lg" onPress={submit} loading={isSubmitting}>
        <Text>Save password</Text>
      </Button>
      <ResendCode {...resend} />
      <AuthFooter prompt="Remembered it?" label="Sign in" href={ROUTES.signIn} />
    </Screen>
  )
}
