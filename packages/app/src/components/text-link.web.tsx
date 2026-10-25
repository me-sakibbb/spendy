import { cn } from '@spendy/ui'
import NextLink from 'next/link'

import type { TextLinkProps } from './text-link'

/** Web side of TextLink: a prefetching <a> styled with the same token classes. */
export function TextLink({ href, children, className }: TextLinkProps) {
  return (
    <NextLink href={href} className={cn('text-link font-semibold', className)}>
      {children}
    </NextLink>
  )
}
