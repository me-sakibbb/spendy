import { OTP_LENGTH } from '@spendy/core'
import type { InputProps } from '@spendy/ui'
import { Platform } from 'react-native'

// Autofill hints shared by every auth form.

export const emailInputProps = {
  placeholder: 'you@example.com',
  keyboardType: 'email-address',
  inputMode: 'email',
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'email',
  textContentType: 'emailAddress',
} satisfies InputProps

export const currentPasswordProps = {
  secureTextEntry: true,
  autoCapitalize: 'none',
  autoComplete: 'current-password',
  textContentType: 'password',
} satisfies InputProps

export const newPasswordProps = {
  secureTextEntry: true,
  autoCapitalize: 'none',
  autoComplete: 'new-password',
  textContentType: 'newPassword',
} satisfies InputProps

export const codeInputProps = {
  placeholder: '•'.repeat(OTP_LENGTH),
  keyboardType: 'number-pad',
  inputMode: 'numeric',
  maxLength: OTP_LENGTH,
  autoComplete: Platform.OS === 'android' ? 'sms-otp' : 'one-time-code',
  textContentType: 'oneTimeCode',
  className: 'text-center text-2xl font-bold tracking-[8px]',
} satisfies InputProps
