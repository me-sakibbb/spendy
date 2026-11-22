import {
  BASE_CURRENCY,
  contactFormSchema,
  dayKey,
  FIAT_CURRENCIES,
  formatMoney,
  loanDueState,
  normalizePhone,
  summarizeContactBalances,
  uuidv7,
  type ContactFormValues,
  type LoanDueState,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import type { Contact } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useZodForm } from '../../lib/use-zod-form'
import { useHaptics, useLedger, useServices, type PhoneContact } from '../../provider/services'
import { useRates } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { formatDueLabel, useLoans } from '../loans/hooks'
import { useToast } from '../toast/toast'

/** All contacts (live and soft-deleted historical ones) for the signed-in user (F27). */
export function useContacts() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.contacts(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listContacts(),
    select: (rows) => ({
      all: rows,
      live: rows.filter((c) => !c.deleted),
      byId: new Map(rows.map((c) => [c.id, c])),
    }),
  })
}

export type ContactBalanceView = Contact & {
  /** Positive = they owe you; negative = you owe them; 0 = settled (BDT poisha). */
  netBase: bigint
  receivablesBase: bigint
  payablesBase: bigint
  openCount: number
  totalCount: number
  balanceLabel: string
  balancePrefix: string
  tone: 'income' | 'expense' | 'neutral'
  nextDueAt: string | null
  nextDueLabel: string | null
  dueState: LoanDueState
}

/** Live contacts enriched with their running balance across all open loans (F27). */
export function useContactBalances() {
  const contacts = useContacts()
  const loans = useLoans()
  const rates = useRates()

  const data = useMemo(() => {
    if (!contacts.data || !loans.data) return null
    const rateData = rates.data ?? { usdBdt: null, pricesUsdt: {} }
    const summaries = summarizeContactBalances(
      contacts.data.live.map((c) => c.id),
      loans.data.items.map((l) => ({
        contactId: l.contactId,
        direction: l.direction,
        asset: l.asset,
        remaining: l.remaining,
        status: l.status,
        dueAt: l.dueAt,
      })),
      rateData,
    )
    const today = dayKey(new Date())

    const items: ContactBalanceView[] = contacts.data.live.map((contact) => {
      const s = summaries.get(contact.id)
      const netBase = s?.netBase ?? 0n
      const absNet = netBase < 0n ? -netBase : netBase
      const formatted = formatMoney(absNet, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)
      const due = loanDueState(
        s?.nextDueAt ?? null,
        (s?.openCount ?? 0) > 0 ? 'open' : 'settled',
        today,
      )

      return {
        ...contact,
        netBase,
        receivablesBase: s?.receivablesBase ?? 0n,
        payablesBase: s?.payablesBase ?? 0n,
        openCount: s?.openCount ?? 0,
        totalCount: s?.totalCount ?? 0,
        balanceLabel: netBase === 0n ? 'Settled' : formatted,
        balancePrefix: netBase > 0n ? 'Owes you' : netBase < 0n ? 'You owe' : '',
        tone: netBase > 0n ? 'income' : netBase < 0n ? 'expense' : 'neutral',
        nextDueAt: s?.nextDueAt ?? null,
        nextDueLabel: formatDueLabel(s?.nextDueAt ?? null, due.state, due.daysDelta),
        dueState: due.state,
      }
    })

    // Open balances first (largest absolute balance first), then alphabetical.
    items.sort((a, b) => {
      const aOpen = a.openCount > 0 ? 1 : 0
      const bOpen = b.openCount > 0 ? 1 : 0
      if (aOpen !== bOpen) return bOpen - aOpen
      const aAbs = a.netBase < 0n ? -a.netBase : a.netBase
      const bAbs = b.netBase < 0n ? -b.netBase : b.netBase
      if (aAbs !== bAbs) return aAbs > bAbs ? -1 : 1
      return a.name.localeCompare(b.name)
    })

    return items
  }, [contacts.data, loans.data, rates.data])

  return {
    data,
    isPending: contacts.isPending || loans.isPending,
    isError: contacts.isError || loans.isError,
    refetch: () => Promise.all([contacts.refetch(), loans.refetch(), rates.refetch()]),
  }
}

/** Add or edit a contact in a bottom sheet (F27). */
export function useContactEditor({
  contact,
  onSaved,
}: {
  contact?: Contact | null
  onSaved?: (id: string) => void
}) {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useZodForm(contactFormSchema, {
    name: contact?.name ?? '',
    phone: contact?.phone ?? '',
  })

  const mutation = useMutation({
    mutationFn: async (values: ContactFormValues) => {
      const id = contact?.id ?? uuidv7(randomBytes(10))
      await ledger.saveContact({
        id,
        name: values.name,
        phone: values.phone || null,
        source: contact?.source ?? 'manual',
        updatedAt: new Date().toISOString(),
      })
      return id
    },
    onSuccess: async (id) => {
      haptics.success()
      setServerError(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
      ])
      onSaved?.(id)
    },
    onError: (err) => setServerError(errorMessage(err)),
  })

  return {
    form,
    error: serverError,
    isSubmitting: mutation.isPending,
    submit: () => void form.handleSubmit((values) => mutation.mutate(values))(),
    resetFor: (target?: Contact | null) => {
      setServerError(null)
      form.reset({ name: target?.name ?? '', phone: target?.phone ?? '' })
    },
  }
}

/** Soft-deletes a contact (blocked by server if they have open loans), with Undo toast. */
export function useDeleteContact() {
  const ledger = useLedger()
  const toast = useToast()
  const haptics = useHaptics()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
    ])

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreContact(id, new Date().toISOString()),
    onSuccess: () => haptics.success(),
    onError: (err) => toast.show({ message: errorMessage(err) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteContact(id, new Date().toISOString()),
    onSuccess: (_deleted, id) => {
      haptics.tap()
      toast.show({
        message: 'Contact removed',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

export type ImportablePhoneContact = PhoneContact & {
  key: string
  alreadyImported: boolean
}

/** Android-only phone contact import state (F27). No-op on web where readPhoneContacts is unset. */
export function usePhoneContactImport() {
  const { readPhoneContacts, randomBytes } = useServices()
  const ledger = useLedger()
  const contacts = useContacts()
  const haptics = useHaptics()
  const toast = useToast()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id

  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rawItems, setRawItems] = useState<PhoneContact[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const items = useMemo<ImportablePhoneContact[]>(() => {
    const existingPhones = new Set<string>()
    const existingNames = new Set<string>()
    for (const c of contacts.data?.live ?? []) {
      const p = normalizePhone(c.phone)
      if (p) existingPhones.add(p)
      else existingNames.add(c.name.trim().toLowerCase())
    }
    const seen = new Set<string>()
    const out: ImportablePhoneContact[] = []
    for (const item of rawItems) {
      const name = item.name.trim()
      if (!name) continue
      const normPhone = normalizePhone(item.phone)
      const dedupeKey = normPhone ? `p:${normPhone}` : `n:${name.toLowerCase()}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const alreadyImported = normPhone
        ? existingPhones.has(normPhone)
        : existingNames.has(name.toLowerCase())
      out.push({ name, phone: item.phone, key: dedupeKey, alreadyImported })
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    return out
  }, [rawItems, contacts.data])

  async function start() {
    if (!readPhoneContacts) return
    setOpen(true)
    setLoading(true)
    setError(null)
    setSelected(new Set())
    try {
      const result = await readPhoneContacts()
      setRawItems(result)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  function toggle(key: string) {
    haptics.tap()
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const importMutation = useMutation({
    mutationFn: async () => {
      const chosen = items.filter((i) => !i.alreadyImported && selected.has(i.key))
      if (chosen.length === 0) return 0
      return ledger.importContacts(
        chosen.map((c) => ({ id: uuidv7(randomBytes(10)), name: c.name, phone: c.phone })),
        new Date().toISOString(),
      )
    },
    onSuccess: async (count) => {
      haptics.success()
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) })
      toast.show({
        message: count === 1 ? '1 contact imported' : `${count} contacts imported`,
      })
    },
    onError: (err) => setError(errorMessage(err)),
  })

  return {
    available: Boolean(readPhoneContacts),
    open,
    loading,
    error,
    items,
    selected,
    selectedCount: selected.size,
    isImporting: importMutation.isPending,
    start,
    close: () => setOpen(false),
    toggle,
    confirm: () => importMutation.mutate(),
  }
}
