import { Button, Chip, cn, Icon, PressableScale, SearchInput, Text } from '@spendy/ui'
import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { ContactRow, useContactBalances } from '../contacts'
import { LoanCard, LoanSummaryStrip } from './components'
import { useLoans, type LoanFilterKind } from './hooks'

type GroupMode = 'loans' | 'people'

/** Loans panel inside the Money tab (F27-F29). Mounted below the Net Worth card & tab switch. */
export function LoansPanel() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const loans = useLoans()
  const contactBalances = useContactBalances()
  const [groupMode, setGroupMode] = useState<GroupMode>('loans')
  const [filter, setFilter] = useState<LoanFilterKind>('all')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    const items = loans.data?.items ?? []
    let open = 0
    let lent = 0
    let borrowed = 0
    let settled = 0
    for (const l of items) {
      if (l.status === 'settled') {
        settled += 1
      } else {
        open += 1
        if (l.direction === 'lent') lent += 1
        else borrowed += 1
      }
    }
    return { open, lent, borrowed, settled }
  }, [loans.data])

  const filteredLoans = useMemo(() => {
    const items = loans.data?.items ?? []
    const q = query.trim().toLowerCase()
    const byStatus = items.filter((l) => {
      if (filter === 'settled') return l.status === 'settled'
      if (filter === 'lent') return l.direction === 'lent' && l.status !== 'settled'
      if (filter === 'borrowed') return l.direction === 'borrowed' && l.status !== 'settled'
      return l.status !== 'settled'
    })
    if (!q) return byStatus
    return byStatus.filter(
      (l) =>
        l.contactName.toLowerCase().includes(q) ||
        (l.note ?? '').toLowerCase().includes(q) ||
        l.accountName.toLowerCase().includes(q) ||
        l.asset.toLowerCase().includes(q),
    )
  }, [loans.data, filter, query])

  const filteredContacts = useMemo(() => {
    const items = contactBalances.data ?? []
    const q = query.trim().toLowerCase()
    const byStatus = items.filter((c) => {
      if (filter === 'lent') return c.netBase > 0n
      if (filter === 'borrowed') return c.netBase < 0n
      if (filter === 'settled') return c.openCount === 0 && c.totalCount > 0
      return c.totalCount > 0
    })
    if (!q) return byStatus
    return byStatus.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [contactBalances.data, filter, query])

  if (loans.isPending || contactBalances.isPending) return <LoadingBlock />
  if (loans.isError || !loans.data) {
    return <RetryBlock message="Couldn't load your loans." onRetry={() => void loans.refetch()} />
  }

  const hasAnyLoans = loans.data.items.length > 0
  const filterOptions: { value: LoanFilterKind; label: string }[] = [
    { value: 'all', label: counts.open > 0 ? `Open · ${counts.open}` : 'Open' },
    { value: 'lent', label: counts.lent > 0 ? `Owed to you · ${counts.lent}` : 'Owed to you' },
    { value: 'borrowed', label: counts.borrowed > 0 ? `You owe · ${counts.borrowed}` : 'You owe' },
    { value: 'settled', label: counts.settled > 0 ? `Settled · ${counts.settled}` : 'Settled' },
  ]

  const resultCount = groupMode === 'loans' ? filteredLoans.length : filteredContacts.length
  const sectionLabel =
    groupMode === 'loans'
      ? resultCount === 1
        ? '1 loan'
        : `${resultCount} loans`
      : resultCount === 1
        ? '1 person'
        : `${resultCount} people`

  return (
    <View className="gap-4">
      {/* Top action bar: always reachable regardless of list length */}
      <View className="flex-row gap-2.5">
        <Button className="flex-1 gap-2" onPress={() => router.push(ROUTES.loanNew)}>
          <Icon name="plus" size={18} className="text-primary-foreground" />
          <Text>Record loan</Text>
        </Button>
        <Button
          variant="secondary"
          className="gap-2 px-4"
          aria-label="Contacts"
          onPress={() => router.push(ROUTES.contacts)}
        >
          <Icon name="users" size={18} className="text-foreground" />
          <Text>{contactBalances.data?.length ?? 0}</Text>
        </Button>
      </View>

      {hasAnyLoans ? (
        <>
          <LoanSummaryStrip
            receivablesLabel={loans.data.receivablesLabel}
            payablesLabel={loans.data.payablesLabel}
          />

          {/* Search + filter chips */}
          <View className="gap-3">
            <SearchInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search person, note, or account"
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              {filterOptions.map((opt) => (
                <Chip
                  key={opt.value}
                  label={opt.label}
                  selected={filter === opt.value}
                  onPress={() => {
                    haptics.tap()
                    setFilter(opt.value)
                  }}
                />
              ))}
            </ScrollView>
          </View>

          {/* Compact overdue callout when relevant */}
          {loans.data.overdueCount > 0 && filter !== 'settled' && !query.trim() ? (
            <View className="bg-destructive/10 flex-row items-center gap-2.5 rounded-lg px-3.5 py-2.5">
              <Icon name="alert-circle" size={16} className="text-destructive" />
              <Text className="text-destructive flex-1 text-xs font-medium">
                {loans.data.overdueCount === 1
                  ? '1 loan is overdue or due today'
                  : `${loans.data.overdueCount} loans are overdue or due today`}
              </Text>
            </View>
          ) : null}

          {/* Section header with compact Loans / By person pill toggle */}
          <View className="flex-row items-center justify-between pt-0.5">
            <Text className="text-muted-foreground text-xs font-medium uppercase tracking-wider">
              {sectionLabel}
            </Text>
            <View className="bg-secondary flex-row rounded-full p-0.5">
              {(['loans', 'people'] as const).map((mode) => {
                const active = groupMode === mode
                return (
                  <PressableScale
                    key={mode}
                    onPress={() => {
                      haptics.tap()
                      setGroupMode(mode)
                    }}
                    className={cn('rounded-full px-3 py-1', active && 'bg-card')}
                  >
                    <Text
                      className={cn(
                        'text-xs font-semibold',
                        active ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {mode === 'loans' ? 'Loans' : 'By person'}
                    </Text>
                  </PressableScale>
                )
              })}
            </View>
          </View>

          {/* Results */}
          {groupMode === 'loans' ? (
            filteredLoans.length === 0 ? (
              <View className="border-border items-center gap-2 rounded-xl border border-dashed px-6 py-9">
                <Icon
                  name={query.trim() ? 'search' : 'check-circle-2'}
                  size={22}
                  className="text-muted-foreground"
                />
                <Text className="text-center font-medium">
                  {query.trim()
                    ? 'No matching loans'
                    : filter === 'settled'
                      ? 'No settled loans yet'
                      : 'All clear here'}
                </Text>
                <Text className="text-muted-foreground text-center text-sm">
                  {query.trim()
                    ? 'Try another name, note, or account.'
                    : filter === 'settled'
                      ? 'Fully repaid loans will appear here.'
                      : 'No open loans match this filter.'}
                </Text>
              </View>
            ) : (
              <View className="gap-2.5">
                {filteredLoans.map((loan) => (
                  <LoanCard
                    key={loan.id}
                    loan={loan}
                    onPress={() => router.push(ROUTES.loan(loan.id))}
                  />
                ))}
              </View>
            )
          ) : filteredContacts.length === 0 ? (
            <View className="border-border items-center gap-2 rounded-xl border border-dashed px-6 py-9">
              <Icon
                name={query.trim() ? 'search' : 'users'}
                size={22}
                className="text-muted-foreground"
              />
              <Text className="text-center font-medium">
                {query.trim() ? 'No matching people' : 'No people match this filter'}
              </Text>
            </View>
          ) : (
            <View className="gap-2.5">
              {filteredContacts.map((contact) => (
                <ContactRow
                  key={contact.id}
                  contact={contact}
                  onPress={() => router.push(ROUTES.contact(contact.id))}
                />
              ))}
            </View>
          )}
        </>
      ) : (
        <View className="border-border items-center gap-3 rounded-xl border border-dashed px-6 py-10">
          <View className="bg-secondary h-14 w-14 items-center justify-center rounded-full">
            <Icon name="hand-coins" size={26} className="text-muted-foreground" />
          </View>
          <View className="items-center gap-1">
            <Text className="text-center text-base font-semibold">Track money lent & borrowed</Text>
            <Text className="text-muted-foreground text-center text-sm">
              Loans update your account balance without changing your net worth or spending reports.
            </Text>
          </View>
        </View>
      )}
    </View>
  )
}
