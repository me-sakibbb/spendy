import { Button, Screen, Text } from '@spendy/ui'

import { FormInput } from '../../components/form-input'
import { ROUTES } from '../../lib/routes'
import { AuthFooter, AuthHeader, FormError } from './components'
import { useForgotPasswordForm } from './hooks'
import { emailInputProps } from './input-props'

export function ForgotPasswordScreen() {
  const { form, submit, isSubmitting, error } = useForgotPasswordForm()

  return (
    <Screen className="justify-center gap-6">
      <AuthHeader
        title="Reset your password"
        subtitle="Enter your account email and we'll send you a code to set a new password."
      />
      <FormInput
        control={form.control}
        name="email"
        label="Email"
        onSubmitEditing={submit}
        {...emailInputProps}
      />
      <FormError message={error} />
      <Button size="lg" onPress={submit} loading={isSubmitting}>
        <Text>Send code</Text>
      </Button>
      <AuthFooter prompt="Remembered it?" label="Sign in" href={ROUTES.signIn} />
    </Screen>
  )
}
