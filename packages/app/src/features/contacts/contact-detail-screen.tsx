import { initials } from '@spendy/core'
import { Avatar, Button, cn, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { useState } from 'react'
import { Linking, Pressable, View } from 'react-native'

import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { ContactRepaymentSheet, LoanCard } from '../loans/components'
import { useLoans } from '../loans/hooks'
import { ContactEditorSheet } from './components'
import { useContactBalances, useDeleteContact } from './hooks'

/** Contact detail (F27, F28): running balance and loan history. Route /contacts/[id]. */
export function ContactDetailScreen() {
  const id = useRouteParam('id')
  const router = useAppRouter()
  const haptics = useHaptics()
  const balances = useContactBalances()
  const loans = useLoans()
  const deletion = useDeleteContact()
  const [editOpen, setEditOpen] = useState(false)
  const [repayOpen, setRepayOpen] = useState(false)

  const contact = balances.data?.find((c) => c.id === id) ?? null
  const personLoans = (loans.data?.items ?? []).filter((l) => l.contactId === id)
  const openLoans = personLoans.filter((l) => l.status !== 'settled')
  const settledLoans = personLoans.filter((l) => l.status === 'settled')

  async function handleDelete() {
    if (!contact) return
    try {
      await deletion.remove(contact.id)
      router.back(ROUTES.contacts)
    } catch {
      // Error toast is shown by useDeleteContact.
    }
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title="Contact"
        onBack={() => router.back(ROUTES.contacts)}
        action={
          contact ? (
            <View className="flex-row gap-2">
              <IconButton icon="pencil" label="Edit contact" onPress={() => setEditOpen(true)} />
              <IconButton
                icon="trash"
                label="Delete contact"
                disabled={deletion.isPending}
                onPress={() => void handleDelete()}
              />
            </View>
          ) : null
        }
      />

      {balances.isPending ? (
        <LoadingBlock />
      ) : balances.isError ? (
        <RetryBlock message="Couldn't load this contact." onRetry={() => void balances.refetch()} />
      ) : !contact ? (
        <Text className="text-muted-foreground">This contact no longer exists.</Text>
      ) : (
        <>
          <View className="bg-hero border-hero-border gap-4 rounded-xl border p-5">
            <View className="flex-row items-center gap-3.5">
              <Avatar initials={initials(contact.name)} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-hero-foreground text-lg font-semibold" numberOfLines={1}>
                  {contact.name}
                </Text>
                {contact.phone ? (
                  <Pressable
                    onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
                    className="flex-row items-center gap-1.5 self-start active:opacity-70"
                  >
                    <Icon name="phone" size={13} className="text-hero-muted" />
                    <Text className="text-hero-muted text-sm">{contact.phone}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <View className="gap-0.5">
              <Text className="text-hero-muted text-xs font-medium uppercase tracking-wider">
                {contact.balancePrefix || 'Running balance'}
              </Text>
              <Text
                className={cn(
                  'text-[36px] font-bold tabular-nums leading-tight',
                  contact.tone === 'income'
                    ? 'text-primary'
                    : contact.tone === 'expense'
                      ? 'text-expense'
                      : 'text-hero-foreground',
                )}
                adjustsFontSizeToFit
                numberOfLines={1}
              >
                {contact.balanceLabel}
              </Text>
            </View>

            <View className="flex-row gap-2.5 pt-1">
              <Button
                variant={openLoans.length > 0 ? 'secondary' : 'default'}
                className="flex-1 gap-1.5"
                onPress={() =>
                  router.push(ROUTES.loanNewWith({ direction: 'lent', contactId: contact.id }))
                }
              >
                <Icon
                  name="arrow-up-right"
                  size={18}
                  className={openLoans.length > 0 ? 'text-foreground' : 'text-primary-foreground'}
                />
                <Text>Lend</Text>
              </Button>
              <Button
                variant="secondary"
                className="flex-1 gap-1.5"
                onPress={() =>
                  router.push(ROUTES.loanNewWith({ direction: 'borrowed', contactId: contact.id }))
                }
              >
                <Icon name="arrow-down-left" size={18} className="text-foreground" />
                <Text>Borrow</Text>
              </Button>
            </View>
          </View>

          {openLoans.length > 0 ? (
            <Button
              size="lg"
              className="gap-2"
              onPress={() => {
                haptics.tap()
                setRepayOpen(true)
              }}
            >
              <Icon name="hand-coins" size={20} className="text-primary-foreground" />
              <Text>Record payment</Text>
            </Button>
          ) : null}

          {openLoans.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-base font-semibold">Open ({openLoans.length})</Text>
              {openLoans.map((loan) => (
                <LoanCard
                  key={loan.id}
                  loan={loan}
                  hideContact
                  onPress={() => router.push(ROUTES.loan(loan.id))}
                />
              ))}
            </View>
          ) : null}

          {settledLoans.length > 0 ? (
            <View className="gap-2.5">
              <Text className="text-muted-foreground text-base font-semibold">
                Settled ({settledLoans.length})
              </Text>
              {settledLoans.map((loan) => (
                <LoanCard
                  key={loan.id}
                  loan={loan}
                  hideContact
                  onPress={() => router.push(ROUTES.loan(loan.id))}
                />
              ))}
            </View>
          ) : null}

          {personLoans.length === 0 ? (
            <Text className="text-muted-foreground text-center text-sm">
              No loans with {contact.name} yet. Tap Lend or Borrow above to record one.
            </Text>
          ) : null}

          <ContactEditorSheet
            open={editOpen}
            contact={contact}
            onClose={() => setEditOpen(false)}
          />
          <ContactRepaymentSheet
            open={repayOpen && openLoans.length > 0}
            contactName={contact.name}
            openLoans={openLoans}
            netBase={contact.netBase}
            onClose={() => setRepayOpen(false)}
          />
        </>
      )}
    </Screen>
  )
}
