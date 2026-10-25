import { cn, Text } from '@spendy/ui'
import type { ReactNode } from 'react'

import { useAppRouter } from '../lib/navigation'

export type TextLinkProps = { href: string; children: ReactNode; className?: string }

/** In-app link on Android; text-link.web.tsx renders a real anchor on web. */
export function TextLink({ href, children, className }: TextLinkProps) {
  const router = useAppRouter()
  return (
    <Text
      role="link"
      onPress={() => router.push(href)}
      className={cn('text-link font-semibold', className)}
    >
      {children}
    </Text>
  )
}
