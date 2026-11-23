'use client'

import { parseAllowedEmailsInput } from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useMemo, useState } from 'react'

import {
  useAddAllowedEmails,
  useAdminAllowedEmails,
  useDeleteAllowedEmail,
  useToggleAllowlist,
} from '@/components/admin/hooks'
import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  AdminToggle,
  Badge,
  ConfirmModal,
  EmptyState,
  SlideOver,
  StatCard,
} from '@/components/admin/ui'
import type { AdminAllowedEmailRecord } from '@/lib/admin/types'

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Allowed emails & invite-only access control (F32). Route /admin/allowed-emails. */
export default function AdminAllowedEmailsPage() {
  const query = useAdminAllowedEmails()
  const addMutation = useAddAllowedEmails()
  const toggleMutation = useToggleAllowlist()
  const deleteMutation = useDeleteAllowedEmail()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'registered' | 'pending'>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [emailsInput, setEmailsInput] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<AdminAllowedEmailRecord | null>(null)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const parsedInput = useMemo(() => parseAllowedEmailsInput(emailsInput), [emailsInput])

  const filtered = useMemo(() => {
    const rows = query.data?.emails ?? []
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (statusFilter === 'registered' && !row.registered) return false
      if (statusFilter === 'pending' && row.registered) return false
      if (!q) return true
      return (
        row.email.includes(q) ||
        (row.note ?? '').toLowerCase().includes(q) ||
        (row.displayName ?? '').toLowerCase().includes(q)
      )
    })
  }, [query.data?.emails, search, statusFilter])

  async function handleToggle(next: boolean) {
    setBanner(null)
    try {
      await toggleMutation.mutateAsync(next)
      setBanner({
        kind: 'ok',
        text: next
          ? 'Allowlist enabled. Only approved emails and admins can use Spendy.'
          : 'Allowlist disabled. Anyone can now sign up and sign in.',
      })
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update allowlist setting.',
      })
    }
  }

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (parsedInput.valid.length === 0) {
      setFormError('Enter at least one valid email address.')
      return
    }
    if (parsedInput.invalid.length > 0) {
      setFormError(
        `Fix invalid email${parsedInput.invalid.length === 1 ? '' : 's'}: ${parsedInput.invalid.slice(0, 3).join(', ')}`,
      )
      return
    }

    try {
      const res = await addMutation.mutateAsync({
        emails: parsedInput.valid,
        note: noteInput.trim() || null,
      })
      const parts: string[] = []
      if (res.added > 0) parts.push(`Added ${res.added} email${res.added === 1 ? '' : 's'}`)
      if (res.skipped > 0) parts.push(`${res.skipped} already allowed`)
      setBanner({ kind: 'ok', text: `${parts.join(' · ') || 'No changes'}.` })
      setEmailsInput('')
      setNoteInput('')
      setAddOpen(false)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to add emails.')
    }
  }

  async function handleDelete() {
    if (!pendingDelete) return
    try {
      await deleteMutation.mutateAsync(pendingDelete.email)
      setBanner({ kind: 'ok', text: `Removed ${pendingDelete.email} from the allowlist.` })
      setPendingDelete(null)
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to remove email.',
      })
      setPendingDelete(null)
    }
  }

  const enabled = query.data?.enabled ?? true

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Allowed emails"
        description="Restrict Spendy sign-ups and sign-ins to approved email addresses."
        action={
          <AdminButton
            onClick={() => {
              setFormError(null)
              setAddOpen(true)
            }}
          >
            <Icon name="plus" size={16} />
            <span>Add emails</span>
          </AdminButton>
        }
      />

      {/* Allowlist mode toggle card */}
      <div className="bg-card border-border flex flex-col justify-between gap-4 rounded-xl border p-5 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-foreground text-base font-semibold">Allowlist mode</h2>
            <Badge variant={enabled ? 'primary' : 'warning'}>
              {enabled ? 'Invite-only active' : 'Open to everyone'}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
            {enabled
              ? 'Only emails listed below (and admins) can sign up, sign in, or refresh sessions. Removing an email immediately revokes non-admin access.'
              : 'Allowlist enforcement is currently paused. Any email can sign up and use the app until you turn this back on.'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-muted-foreground text-xs font-medium">
            {enabled ? 'Enabled' : 'Disabled'}
          </span>
          <AdminToggle
            checked={enabled}
            onChange={(next) => void handleToggle(next)}
            label="Toggle email allowlist enforcement"
            disabled={query.isPending || toggleMutation.isPending}
          />
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Allowed emails"
          value={query.data?.summary.total ?? '—'}
          icon="key-round"
        />
        <StatCard
          label="Registered"
          value={query.data?.summary.registered ?? '—'}
          hint="Already created an account"
          icon="check-circle-2"
        />
        <StatCard
          label="Pending invite"
          value={query.data?.summary.pending ?? '—'}
          hint="Allowed, not signed up yet"
          icon="clock"
        />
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

      {/* Search & filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <AdminInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, name, or note…"
            aria-label="Search allowed emails"
          />
        </div>
        <div className="w-44">
          <AdminSelect
            aria-label="Filter by registration status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'registered' | 'pending')}
          >
            <option value="all">All statuses</option>
            <option value="registered">Registered</option>
            <option value="pending">Pending invite</option>
          </AdminSelect>
        </div>
      </div>

      {/* List */}
      {query.isPending ? (
        <div className="bg-card border-border text-muted-foreground rounded-xl border p-8 text-center text-sm">
          Loading allowed emails…
        </div>
      ) : query.isError ? (
        <div className="bg-card border-destructive/30 text-destructive rounded-xl border p-6 text-sm">
          {query.error instanceof Error ? query.error.message : 'Could not load allowed emails.'}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="key-round"
          title={query.data.emails.length === 0 ? 'No allowed emails yet' : 'No matching emails'}
          description={
            query.data.emails.length === 0
              ? 'Add email addresses to grant people access to Spendy.'
              : 'Try clearing your search query or status filter.'
          }
          action={
            query.data.emails.length === 0 ? (
              <AdminButton onClick={() => setAddOpen(true)}>
                <Icon name="plus" size={16} />
                <span>Add emails</span>
              </AdminButton>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-card border-border overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-border text-muted-foreground border-b text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Note</th>
                <th className="px-4 py-3 font-semibold">Added</th>
                <th className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {filtered.map((row) => (
                <tr key={row.email} className="hover:bg-secondary/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="text-foreground font-medium">{row.email}</span>
                      {row.isAdmin ? <Badge variant="primary">Admin</Badge> : null}
                    </div>
                    {row.displayName ? (
                      <div className="text-muted-foreground text-xs">{row.displayName}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    {row.registered ? (
                      <Badge variant="primary">Registered</Badge>
                    ) : (
                      <Badge variant="muted">Pending</Badge>
                    )}
                  </td>
                  <td className="text-muted-foreground max-w-xs truncate px-4 py-3 text-xs">
                    {row.note ?? '—'}
                  </td>
                  <td className="text-muted-foreground px-4 py-3 text-xs">
                    <div>{formatDate(row.createdAt)}</div>
                    {row.addedByEmail ? (
                      <div className="text-[11px] opacity-75">by {row.addedByEmail}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setPendingDelete(row)}
                      aria-label={`Remove ${row.email}`}
                    >
                      <Icon name="trash" size={14} className="text-destructive" />
                      <span className="text-destructive">Remove</span>
                    </AdminButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add emails slide-over */}
      <SlideOver
        open={addOpen}
        onClose={() => {
          if (!addMutation.isPending) setAddOpen(false)
        }}
        title="Add allowed emails"
        subtitle="Add one email or paste multiple separated by commas or new lines."
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => setAddOpen(false)}
              disabled={addMutation.isPending}
            >
              Cancel
            </AdminButton>
            <AdminButton
              type="submit"
              form="add-allowed-emails-form"
              loading={addMutation.isPending}
              disabled={parsedInput.valid.length === 0}
            >
              Add {parsedInput.valid.length > 0 ? `(${parsedInput.valid.length})` : ''}
            </AdminButton>
          </>
        }
      >
        <form
          id="add-allowed-emails-form"
          onSubmit={(e) => void handleAddSubmit(e)}
          className="flex flex-col gap-5"
        >
          <AdminField
            label="Email addresses"
            hint="One per line, or separated by commas. Duplicates and uppercase letters are normalized automatically."
            error={formError ?? undefined}
          >
            <textarea
              value={emailsInput}
              onChange={(e) => {
                setEmailsInput(e.target.value)
                setFormError(null)
              }}
              rows={6}
              placeholder={'alice@example.com\nbob@example.com'}
              className="bg-secondary/60 border-border text-foreground placeholder:text-muted-foreground focus:border-primary w-full rounded-lg border p-3 text-sm outline-none transition-colors"
              autoFocus
            />
          </AdminField>

          {emailsInput.trim().length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="primary">{parsedInput.valid.length} valid</Badge>
              {parsedInput.invalid.length > 0 ? (
                <Badge variant="danger">
                  {parsedInput.invalid.length} invalid ({parsedInput.invalid.slice(0, 2).join(', ')}
                  {parsedInput.invalid.length > 2 ? '…' : ''})
                </Badge>
              ) : null}
            </div>
          ) : null}

          <AdminField label="Note (optional)" hint="e.g. Family, Beta tester, Team member">
            <AdminInput
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              maxLength={200}
              placeholder="Optional note for these emails"
            />
          </AdminField>
        </form>
      </SlideOver>

      {/* Remove confirmation modal */}
      <ConfirmModal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void handleDelete()}
        loading={deleteMutation.isPending}
        title={`Remove ${pendingDelete?.email ?? ''}?`}
        message={
          pendingDelete?.isAdmin
            ? 'This email belongs to an admin. Admins always retain access even when not on the allowlist, unless their admin role is revoked first.'
            : enabled
              ? 'This email will no longer be able to sign up or sign in while allowlist mode is active. Any active sessions for this user will be revoked immediately.'
              : 'Removes this email from the allowlist. If you turn allowlist mode back on later, they will no longer have access.'
        }
        confirmLabel="Remove email"
        destructive
      />
    </div>
  )
}
