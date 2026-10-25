import { z } from 'zod'

/** Length of the email codes Supabase sends (Auth > Email OTP length; default 6). */
export const OTP_LENGTH = 6

/** bcrypt, which Supabase Auth uses, ignores bytes past 72. */
const PASSWORD_MIN = 8
const PASSWORD_MAX = 72

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Enter your email')
  .pipe(z.email('Enter a valid email'))

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters`)

export const otpSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`)

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
})

export const signUpSchema = z.object({ email: emailSchema, password: passwordSchema })

export const verifyEmailSchema = z.object({ email: emailSchema, token: otpSchema })

export const forgotPasswordSchema = z.object({ email: emailSchema })

export const resetPasswordSchema = z.object({
  email: emailSchema,
  token: otpSchema,
  password: passwordSchema,
})

export type SignInInput = z.input<typeof signInSchema>
export type SignUpInput = z.input<typeof signUpSchema>
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>
