import { Button, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { FormInput } from '../../components/form-input'
import { TextLink } from '../../components/text-link'
import { ROUTES } from '../../lib/routes'
import { AuthFooter, AuthHeader, FormError, GoogleButton, OrDivider } from './components'
import { useGoogleSignIn, useSignInForm } from './hooks'
import { currentPasswordProps, emailInputProps } from './input-props'

export function SignInScreen({ initialError }: { initialError?: string | null } = {}) {
  const { form, submit, isSubmitting, error } = useSignInForm()
  const google = useGoogleSignIn()

  return (
    <Screen className="justify-center gap-6">
      <AuthHeader title="Welcome back" subtitle="Sign in to see what you can still spend today." />
      <GoogleButton onPress={google.signIn} loading={google.isPending} />
      <OrDivider />
      <View className="gap-4">
        <FormInput control={form.control} name="email" label="Email" {...emailInputProps} />
        <FormInput
          control={form.control}
          name="password"
          label="Password"
          onSubmitEditing={submit}
          {...currentPasswordProps}
        />
        <TextLink href={ROUTES.forgotPassword} className="self-end">
          Forgot password?
        </TextLink>
      </View>
      <FormError message={error ?? google.error ?? initialError ?? null} />
      <Button size="lg" onPress={submit} loading={isSubmitting}>
        <Text>Sign in</Text>
      </Button>
      <AuthFooter prompt="New to Spendy?" label="Get started" href={ROUTES.getStarted} />
    </Screen>
  )
}
