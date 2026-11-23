'use client'

import { Icon } from '@spendy/ui'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

const NAV_ITEMS = [
  { href: '/admin', label: 'Overview', icon: 'chart-pie', exact: true },
  { href: '/admin/assets', label: 'Coins & assets', icon: 'coins', exact: false },
  { href: '/admin/templates', label: 'Asset templates', icon: 'wallet', exact: false },
  { href: '/admin/fees', label: 'Fee presets', icon: 'receipt-text', exact: false },
  { href: '/admin/categories', label: 'Default categories', icon: 'tag', exact: false },
  { href: '/admin/users', label: 'Users & roles', icon: 'users', exact: false },
  { href: '/admin/allowed-emails', label: 'Allowed emails', icon: 'key-round', exact: false },
] as const

/**
 * Desktop-width responsive shell for the web-only Admin Panel (F31, F32).
 * Uses Midnight Mint design tokens and collapses the sidebar into a horizontal bar on mobile.
 */
export function AdminShell({
  adminEmail,
  children,
}: {
  adminEmail: string | null
  children: ReactNode
}) {
  const pathname = usePathname()

  const isActive = (href: string, exact: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)

  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="bg-card border-border hidden w-64 shrink-0 flex-col border-r lg:flex">
        <div className="border-border flex items-center gap-3 border-b px-5 py-5">
          <div className="bg-primary text-primary-foreground flex h-9 w-9 items-center justify-center rounded-lg">
            <Icon name="shield" size={18} />
          </div>
          <div className="min-w-0">
            <div className="text-foreground text-base font-semibold tracking-tight">
              Spendy Admin
            </div>
            <div className="text-muted-foreground truncate text-xs">Catalog &amp; users</div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-3" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href, item.exact)
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-primary/15 text-link'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="border-border flex flex-col gap-3 border-t p-4">
          {adminEmail ? (
            <div className="bg-secondary/60 rounded-lg px-3 py-2">
              <div className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                Signed in as admin
              </div>
              <div className="text-foreground mt-0.5 truncate text-xs font-medium">
                {adminEmail}
              </div>
            </div>
          ) : null}
          <Link
            href="/"
            className="text-muted-foreground hover:bg-secondary hover:text-foreground flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
          >
            <Icon name="arrow-left" size={16} />
            <span>Back to Spendy</span>
          </Link>
        </div>
      </aside>

      {/* Mobile / tablet top nav */}
      <header className="bg-card border-border border-b lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-primary text-primary-foreground flex h-8 w-8 items-center justify-center rounded-lg">
              <Icon name="shield" size={16} />
            </div>
            <span className="text-foreground text-base font-semibold">Spendy Admin</span>
          </div>
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-xs font-medium"
          >
            <Icon name="arrow-left" size={14} />
            <span>Back to app</span>
          </Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2.5" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href, item.exact)
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  active
                    ? 'bg-primary/15 text-link'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                <Icon name={item.icon} size={14} />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>
      </header>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  )
}
