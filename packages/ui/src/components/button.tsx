import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { ActivityIndicator, Pressable } from 'react-native'

import { cn } from '../lib/utils'
import { TextClassContext } from './text'

const buttonVariants = cva(
  'flex-row items-center justify-center rounded-md active:opacity-90 disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary',
        secondary: 'bg-secondary',
        destructive: 'bg-destructive',
        outline: 'border border-input bg-background',
        ghost: 'active:bg-accent',
      },
      size: {
        default: 'h-12 px-5',
        sm: 'h-9 px-3',
        lg: 'h-14 px-8',
        icon: 'h-12 w-12',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

const buttonTextVariants = cva('text-base font-medium', {
  variants: {
    variant: {
      default: 'text-primary-foreground',
      secondary: 'text-secondary-foreground',
      destructive: 'text-destructive-foreground',
      outline: 'text-foreground',
      ghost: 'text-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
})

type ButtonProps = React.ComponentProps<typeof Pressable> &
  VariantProps<typeof buttonVariants> & {
    /** Shows a spinner in place of the label and blocks presses. */
    loading?: boolean
  }

function Button({ className, variant, size, loading, disabled, children, ...props }: ButtonProps) {
  const textClass = buttonTextVariants({ variant })
  return (
    <TextClassContext.Provider value={textClass}>
      <Pressable
        role="button"
        aria-busy={loading}
        disabled={disabled || loading}
        className={cn(
          (disabled || loading) && 'opacity-50',
          buttonVariants({ variant, size }),
          className,
        )}
        {...props}
      >
        {loading ? <ActivityIndicator className={textClass} /> : children}
      </Pressable>
    </TextClassContext.Provider>
  )
}

export { Button, buttonVariants, buttonTextVariants }
export type { ButtonProps }
