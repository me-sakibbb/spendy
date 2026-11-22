'use client'

import { initials, type AdminSupportAction, type AdminUserAction } from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useEffect, useState } from 'react'

import { useAdminUserAction, useAdminUsers, useAdminUserSupport } from '@/components/admin/hooks'
import {
  AdminButton,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  Badge,
  ConfirmModal,
  EmptyState,
  SlideOver,
  StatCard,
} from '@/components/admin/ui'
import type { AdminUserRecord, AdminUserStatus } from '@/lib/admin/types'

const STATUS_BADGE: Record<
  AdminUserStatus,
  { label: string; variant: 'primary' | 'danger' | 'warning' }
> = {
  active: { label: 'Active', variant: 'primary' },
  suspended: { label: 'Suspended', variant: 'danger' },
  unverified: { label: 'Unverified', variant: 'warning' },
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Never'
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never'
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

type PendingConfirm = {
  user: AdminUserRecord
  action: AdminUserAction
  title: string
  message: string
  confirmLabel: string
  destructive: boolean
}

/** User and role management + support tools (F32). Route /admin/users. */
export default function AdminUsersPage() {
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim())
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  const usersQuery = useAdminUsers({ q: query, role: roleFilter, status: statusFilter, page })
  const userAction = useAdminUserAction()
  const supportAction = useAdminUserSupport()

  const data = usersQuery.data
  const currentUserId = data?.currentUserId
  const selectedUser = data?.users.find((u) => u.id === selectedUserId) ?? null
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1

  function requestAction(user: AdminUserRecord, action: AdminUserAction) {
    const label = user.displayName || user.email || user.id
    const configs: Record<AdminUserAction, Omit<PendingConfirm, 'user' | 'action'>> = {
      suspend: {
        title: `Suspend ${label}?`,
        message:
          'This bans the user in Supabase Auth so they cannot sign in or refresh sessions until reactivated. Their data stays intact.',
        confirmLabel: 'Suspend user',
        destructive: true,
      },
      reactivate: {
        title: `Reactivate ${label}?`,
        message: 'Removes the Auth ban so the user can sign in again immediately.',
        confirmLabel: 'Reactivate user',
        destructive: false,
      },
      promote: {
        title: `Make ${label} an admin?`,
        message:
          'Grants full access to the Admin Panel, catalog writes, and user management after their next session refresh.',
        confirmLabel: 'Promote to admin',
        destructive: false,
      },
      demote: {
        title: `Remove admin role from ${label}?`,
        message:
          'Revokes access to /admin and /api/admin/* immediately. They remain a standard user.',
        confirmLabel: 'Revoke admin',
        destructive: true,
      },
    }
    setPendingConfirm({ user, action, ...configs[action] })
  }

  async function executeAction() {
    if (!pendingConfirm) return
    try {
      await userAction.mutateAsync({
        userId: pendingConfirm.user.id,
        action: pendingConfirm.action,
      })
      setBanner({ kind: 'ok', text: `Updated ${pendingConfirm.user.email ?? 'user'}.` })
      setPendingConfirm(null)
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Action failed',
      })
      setPendingConfirm(null)
    }
  }

  async function runSupport(user: AdminUserRecord, action: AdminSupportAction) {
    try {
      const res = await supportAction.mutateAsync({ userId: user.id, action })
      setBanner({ kind: 'ok', text: res.message })
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Support action failed',
      })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Users & roles"
        description="Inspect accounts, manage admin privileges, suspend or reactivate users, and run support actions (F32)."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total users" value={data?.summary.total ?? '—'} icon="users" />
        <StatCard label="Onboarded" value={data?.summary.onboarded ?? '—'} icon="check-circle-2" />
        <StatCard label="Admins" value={data?.summary.admins ?? '—'} icon="shield" />
        <StatCard label="Suspended" value={data?.summary.suspended ?? '—'} icon="alert-circle" />
      </div>

      {banner ? (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            banner.kind === 'ok'
              ? 'bg-primary/10 border-primary/30 text-foreground'
              : 'bg-destructive/10 border-destructive/30 text-destructive'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-muted-foreground hover:text-foreground text-xs"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Search & filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <AdminInput
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email, or user ID…"
            aria-label="Search users"
          />
        </div>
        <div className="flex gap-3">
          <div className="w-36">
            <AdminSelect
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="all">All roles</option>
              <option value="admin">Admins</option>
              <option value="user">Users</option>
            </AdminSelect>
          </div>
          <div className="w-40">
            <AdminSelect
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="unverified">Unverified</option>
              <option value="suspended">Suspended</option>
            </AdminSelect>
          </div>
        </div>
      </div>

      {usersQuery.isPending ? (
        <div className="bg-card border-border text-muted-foreground rounded-xl border p-8 text-center text-sm">
          Loading users…
        </div>
      ) : usersQuery.isError ? (
        <div className="bg-card border-destructive/30 text-destructive rounded-xl border p-6 text-sm">
          {usersQuery.error instanceof Error ? usersQuery.error.message : 'Could not load users.'}
        </div>
      ) : !data || data.users.length === 0 ? (
        <EmptyState
          icon="users"
          title="No matching users"
          description="Try clearing your search query or filters."
        />
      ) : (
        <>
          <div className="bg-card border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-border text-muted-foreground border-b text-xs uppercase tracking-wider">
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Activity</th>
                  <th className="px-4 py-3 font-semibold">Joined</th>
                  <th className="px-4 py-3 font-semibold">Last sign-in</th>
                  <th className="px-4 py-3 text-right font-semibold">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.users.map((user) => {
                  const statusMeta = STATUS_BADGE[user.status]
                  const isSelf = user.id === currentUserId
                  return (
                    <tr
                      key={user.id}
                      onClick={() => setSelectedUserId(user.id)}
                      className="hover:bg-secondary/30 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="bg-secondary text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                            {initials(user.displayName ?? user.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-foreground truncate font-medium">
                                {user.displayName ?? 'Unnamed user'}
                              </span>
                              {isSelf ? <Badge variant="muted">You</Badge> : null}
                            </div>
                            <div className="text-muted-foreground truncate text-xs">
                              {user.email ?? 'No email'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {user.role === 'admin' ? (
                          <Badge variant="primary">Admin</Badge>
                        ) : (
                          <Badge variant="muted">User</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </td>
                      <td className="text-muted-foreground px-4 py-3 text-xs tabular-nums">
                        {user.stats.accounts} acct · {user.stats.transactions} tx
                      </td>
                      <td className="text-muted-foreground px-4 py-3 text-xs">
                        {formatDate(user.createdAt)}
                      </td>
                      <td className="text-muted-foreground px-4 py-3 text-xs">
                        {formatDate(user.lastSignInAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <AdminButton
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedUserId(user.id)
                          }}
                        >
                          <span>Manage</span>
                          <Icon name="chevron-right" size={14} />
                        </AdminButton>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground tabular-nums">
                Showing page {data.page} of {totalPages} ({data.total} users)
              </span>
              <div className="flex gap-2">
                <AdminButton
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </AdminButton>
                <AdminButton
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </AdminButton>
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* User detail & support slide-over */}
      <SlideOver
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUserId(null)}
        title={selectedUser?.displayName ?? selectedUser?.email ?? 'User details'}
        subtitle={selectedUser?.email ?? undefined}
      >
        {selectedUser ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={selectedUser.role === 'admin' ? 'primary' : 'muted'}>
                {selectedUser.role === 'admin' ? 'Admin' : 'User'}
              </Badge>
              <Badge variant={STATUS_BADGE[selectedUser.status].variant}>
                {STATUS_BADGE[selectedUser.status].label}
              </Badge>
              {selectedUser.onboardingCompletedAt ? (
                <Badge>Onboarded</Badge>
              ) : (
                <Badge variant="muted">Pending onboarding</Badge>
              )}
              {selectedUser.id === currentUserId ? <Badge variant="muted">You</Badge> : null}
            </div>

            {/* Data counts */}
            <div>
              <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                Ledger summary
              </h3>
              <div className="mt-2.5 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {[
                  { label: 'Accounts', value: selectedUser.stats.accounts },
                  { label: 'Transactions', value: selectedUser.stats.transactions },
                  { label: 'Budgets', value: selectedUser.stats.budgets },
                  { label: 'Loans', value: selectedUser.stats.loans },
                  { label: 'Contacts', value: selectedUser.stats.contacts },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="bg-secondary/50 border-border rounded-lg border p-2.5 text-center"
                  >
                    <div className="text-foreground text-lg font-bold tabular-nums">
                      {item.value}
                    </div>
                    <div className="text-muted-foreground text-[11px]">{item.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Metadata */}
            <div className="bg-secondary/40 border-border divide-border divide-y rounded-xl border text-xs">
              {[
                { label: 'User ID', value: selectedUser.id },
                {
                  label: 'Auth providers',
                  value: selectedUser.providers.length ? selectedUser.providers.join(', ') : '—',
                },
                { label: 'Joined', value: formatDateTime(selectedUser.createdAt) },
                { label: 'Email confirmed', value: formatDateTime(selectedUser.emailConfirmedAt) },
                { label: 'Last sign-in', value: formatDateTime(selectedUser.lastSignInAt) },
                {
                  label: 'Preferences',
                  value: `${selectedUser.displayCurrency ?? 'BDT'} · ${selectedUser.theme ?? 'system'} · Cloud AI ${selectedUser.cloudAiEnabled === false ? 'off' : 'on'}`,
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 px-3.5 py-2.5"
                >
                  <span className="text-muted-foreground shrink-0">{row.label}</span>
                  <span className="text-foreground truncate font-medium">{row.value}</span>
                </div>
              ))}
            </div>

            {/* Role management */}
            <div className="border-border flex flex-col gap-3 rounded-xl border p-4">
              <div>
                <h3 className="text-foreground text-sm font-semibold">Role</h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  Admins can manage the starter catalog and other user accounts.
                </p>
              </div>
              {selectedUser.role === 'admin' ? (
                <AdminButton
                  variant="secondary"
                  disabled={selectedUser.id === currentUserId || userAction.isPending}
                  onClick={() => requestAction(selectedUser, 'demote')}
                >
                  Revoke admin role
                </AdminButton>
              ) : (
                <AdminButton
                  variant="secondary"
                  disabled={userAction.isPending}
                  onClick={() => requestAction(selectedUser, 'promote')}
                >
                  Promote to admin
                </AdminButton>
              )}
              {selectedUser.id === currentUserId ? (
                <p className="text-muted-foreground text-[11px]">
                  You cannot demote or suspend your own account.
                </p>
              ) : null}
            </div>

            {/* Account access */}
            <div className="border-border flex flex-col gap-3 rounded-xl border p-4">
              <div>
                <h3 className="text-foreground text-sm font-semibold">Account access</h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  Suspended users are banned in Supabase Auth until reactivated.
                </p>
              </div>
              {selectedUser.status === 'suspended' ? (
                <AdminButton
                  variant="primary"
                  disabled={userAction.isPending}
                  onClick={() => requestAction(selectedUser, 'reactivate')}
                >
                  Reactivate user
                </AdminButton>
              ) : (
                <AdminButton
                  variant="destructive"
                  disabled={selectedUser.id === currentUserId || userAction.isPending}
                  onClick={() => requestAction(selectedUser, 'suspend')}
                >
                  Suspend user
                </AdminButton>
              )}
            </div>

            {/* Support tools */}
            <div className="border-border flex flex-col gap-3 rounded-xl border p-4">
              <div>
                <h3 className="text-foreground text-sm font-semibold">Support tools</h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  Send auth codes directly to the user&apos;s email address.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {!selectedUser.emailConfirmedAt ? (
                  <AdminButton
                    variant="secondary"
                    loading={supportAction.isPending}
                    disabled={!selectedUser.email}
                    onClick={() => void runSupport(selectedUser, 'resend_verification')}
                  >
                    Resend verification code
                  </AdminButton>
                ) : null}
                <AdminButton
                  variant="secondary"
                  loading={supportAction.isPending}
                  disabled={!selectedUser.email}
                  onClick={() => void runSupport(selectedUser, 'send_password_reset')}
                >
                  Send password reset code
                </AdminButton>
              </div>
            </div>
          </div>
        ) : null}
      </SlideOver>

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => void executeAction()}
        loading={userAction.isPending}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel ?? 'Confirm'}
        destructive={pendingConfirm?.destructive ?? true}
      />
    </div>
  )
}
