import './globals.css'

import type { Metadata, Viewport } from 'next'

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
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body className="bg-background">{children}</body>
    </html>
  )
}
