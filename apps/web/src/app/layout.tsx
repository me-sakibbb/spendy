import './globals.css'

import { SpendyLoader } from '@spendy/ui'
import type { Metadata, Viewport } from 'next'
import { Manrope } from 'next/font/google'
import { Suspense } from 'react'

import { Providers } from './providers'

// docs/design.md type family; Android bundles the same weights via the expo-font plugin.
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' })

export const metadata: Metadata = {
  title: 'Spendy',
  description: 'Know what you can still spend today.',
  applicationName: 'Spendy',
}

// Mobile-first: the web app is mainly used from phone browsers and as an installed PWA.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F4F7F5' },
    { media: '(prefers-color-scheme: dark)', color: '#0B0F0E' },
  ],
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={manrope.variable}>
      <body className="bg-background">
        {/* The app reads the current time (Dhaka month, TanStack Query) while rendering, so it
            renders per request behind this boundary instead of during the prerender. */}
        <Suspense
          fallback={
            <div className="bg-background flex min-h-screen flex-1 items-center justify-center">
              <SpendyLoader variant="splash" />
            </div>
          }
        >
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  )
}
