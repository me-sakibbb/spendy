'use client'

import { Icon } from '@spendy/ui'
import Link from 'next/link'

import {
  useAdminDefaultCategories,
  useAdminFeePresets,
  useAdminFxRate,
  useAdminTemplates,
  useAdminUsers,
} from '@/components/admin/hooks'
import { AdminPageHeader, Badge, StatCard } from '@/components/admin/ui'

/** Admin Panel Overview (F31, F32). Route /admin (web-only). */
export default function AdminOverviewPage() {
  const templates = useAdminTemplates()
  const presets = useAdminFeePresets()
  const categories = useAdminDefaultCategories()
  const fxRate = useAdminFxRate()
  const users = useAdminUsers({ q: '', role: 'all', status: 'all', page: 1, perPage: 5 })

  const activeTemplates = templates.data?.filter((t) => t.active).length ?? 0
  const totalTemplates = templates.data?.length ?? 0
  const activePresets = presets.data?.filter((p) => p.active).length ?? 0
  const totalPresets = presets.data?.length ?? 0
  const parentCategories = categories.data?.filter((c) => !c.parent_id).length ?? 0
  const subCategories = categories.data?.filter((c) => Boolean(c.parent_id)).length ?? 0

  return (
    <div className="flex flex-col gap-8">
      <AdminPageHeader
        title="Overview"
        description="System health, catalog counts, and user summary."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total users"
          value={users.data?.summary.total ?? '—'}
          hint={
            users.data
              ? `${users.data.summary.admins} admin · ${users.data.summary.suspended} suspended`
              : 'Loading…'
          }
          icon="users"
        />
        <StatCard
          label="Asset templates"
          value={templates.isPending ? '—' : activeTemplates}
          hint={`${totalTemplates} total (${totalTemplates - activeTemplates} inactive)`}
          icon="wallet"
        />
        <StatCard
          label="Fee presets"
          value={presets.isPending ? '—' : activePresets}
          hint={`${totalPresets} total configured`}
          icon="receipt-text"
        />
        <StatCard
          label="Default categories"
          value={categories.isPending ? '—' : (categories.data?.length ?? 0)}
          hint={`${parentCategories} top-level · ${subCategories} subcategories`}
          icon="tag"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="bg-card border-border rounded-xl border p-5 lg:col-span-2">
          <h2 className="text-foreground text-base font-semibold">Quick links</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Jump straight into catalog maintenance or user support.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                href: '/admin/templates',
                title: 'Asset templates',
                desc: 'Add or update wallets, banks and crypto exchanges',
                icon: 'wallet',
              },
              {
                href: '/admin/fees',
                title: 'Fee presets',
                desc: 'Configure bKash, Nagad, Rocket and custom fee rules',
                icon: 'receipt-text',
              },
              {
                href: '/admin/categories',
                title: 'Default categories',
                desc: 'Maintain categories seeded to new sign-ups',
                icon: 'tag',
              },
              {
                href: '/admin/users',
                title: 'Users & roles',
                desc: 'Search accounts, suspend/reactivate, manage admins',
                icon: 'users',
              },
              {
                href: '/admin/allowed-emails',
                title: 'Allowed emails',
                desc: 'Control invite-only access and manage approved emails',
                icon: 'key-round',
              },
            ].map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="border-border bg-secondary/40 hover:bg-secondary flex items-start gap-3 rounded-xl border p-4 transition-colors"
              >
                <div className="bg-card border-border flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border">
                  <Icon name={card.icon} size={18} className="text-foreground" />
                </div>
                <div className="min-w-0">
                  <div className="text-foreground text-sm font-semibold">{card.title}</div>
                  <div className="text-muted-foreground mt-0.5 text-xs">{card.desc}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="bg-card border-border flex flex-col justify-between rounded-xl border p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-foreground text-base font-semibold">Live FX cache</h2>
              <Badge variant={fxRate.data ? 'primary' : 'warning'}>
                {fxRate.data ? 'Active' : 'Missing'}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              Refreshed hourly by the server-side `refresh-rates` job.
            </p>
            <div className="mt-5">
              <div className="text-muted-foreground text-xs font-medium">USD → BDT</div>
              <div className="text-foreground mt-1 text-2xl font-bold tabular-nums">
                {fxRate.data ? `৳${Number(fxRate.data.rate).toFixed(4)}` : '—'}
              </div>
              {fxRate.data ? (
                <div className="text-muted-foreground mt-2 space-y-0.5 text-xs">
                  <div>Source: {fxRate.data.source}</div>
                  <div>Updated: {new Date(fxRate.data.fetched_at).toLocaleString()}</div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
