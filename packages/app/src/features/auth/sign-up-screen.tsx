import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { ROUTES } from '../../lib/routes'
import { AuthFooter, AuthHeader, FormError, GoogleButton, OrDivider } from './components'
import { usePreferencesDraft } from '../preferences-draft/hooks'
import { useGoogleSignIn, useSignUpForm } from './hooks'
import { emailInputProps, newPasswordProps } from './input-props'

export function SignUpScreen() {
  const { form, submit, isSubmitting, error } = useSignUpForm()
  const google = useGoogleSignIn()
  const name = usePreferencesDraft().data?.preferences.displayName

  return (
    <Screen className="justify-center gap-6">
      <AuthHeader
        title={name ? `Nice to meet you, ${name}` : 'Create your account'}
        subtitle={
          name
            ? "Create your account to save your setup. Next you'll add where you keep your money."
            : "Log spending in seconds and always know what's left for today."
        }
      />
      <GoogleButton onPress={google.signIn} loading={google.isPending} />
      <OrDivider />
      <View className="gap-4">
        <FormInput control={form.control} name="email" label="Email" {...emailInputProps} />
        <FormInput
          control={form.control}
          name="password"
          label="Password"
          hint="At least 8 characters"
          onSubmitEditing={submit}
          {...newPasswordProps}
        />
      </View>
      <FormError message={error ?? google.error} />
      <Button size="lg" onPress={submit} loading={isSubmitting}>
        <Text>Create account</Text>
      </Button>
      <AuthFooter prompt="Already have an account?" label="Sign in" href={ROUTES.signIn} />
    </Screen>
  )
}
