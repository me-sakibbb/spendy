import { initials } from '@spendy/core'
import {
  AccountMark,
  Avatar,
  BottomSheet,
  Button,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Text,
} from '@spendy/ui'
import { useState } from 'react'
import { View } from 'react-native'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useSignOut } from '../auth/hooks'
import { useSession } from '../auth/session'
import { useProfile } from '../profile/hooks'
import { useResetUserData } from './hooks'

/**
 * Profile and settings, opened from the top-bar avatar. Route /settings, outside the tabs.
 * Recurring, contacts, export and app lock rows join with their features.
 */
export function SettingsScreen() {
  const router = useAppRouter()
  const name = useProfile().data?.display_name
  const email = useSession().session?.user.email
  const { signOut, isPending } = useSignOut()
  const { reset, isPending: isResetting } = useResetUserData()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const handleConfirmReset = () => {
    void reset().then(() => setConfirmOpen(false))
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Settings" onBack={() => router.back(ROUTES.home)} />
      <ListRow
        title={name ?? 'Your profile'}
        subtitle={email}
        leading={<Avatar initials={initials(name)} />}
      />
      <View className="gap-2.5">
        <ListRow
          title="Categories"
          subtitle="Add, rename, archive and reorder"
          leading={<AccountMark icon="tag" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.categories)}
        />
        <ListRow
          title="Contacts"
          subtitle="People you lend to or borrow from"
          leading={<AccountMark icon="users" />}
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => router.push(ROUTES.contacts)}
        />
      </View>

      <View className="gap-2.5">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
          Danger zone
        </Text>
        <ListRow
          title="Reset all data"
          subtitle="Delete all transactions, accounts, budgets, loans and contacts"
          leading={
            <View className="bg-destructive/10 h-10 w-10 items-center justify-center rounded-md">
              <Icon name="rotate-ccw" size={18} className="text-destructive" />
            </View>
          }
          trailing={<Icon name="chevron-right" className="text-muted-foreground" />}
          onPress={() => setConfirmOpen(true)}
        />
      </View>

      <Button variant="secondary" onPress={signOut} loading={isPending}>
        <Text>Sign out</Text>
      </Button>

      <BottomSheet
        open={confirmOpen}
        onClose={() => {
          if (!isResetting) setConfirmOpen(false)
        }}
        label="Reset all data"
      >
        <View className="gap-5">
          <View className="items-center gap-2">
            <View className="bg-destructive/10 h-12 w-12 items-center justify-center rounded-md">
              <Icon name="alert-circle" size={22} className="text-destructive" />
            </View>
            <Text role="heading" className="text-center text-xl font-semibold tracking-tight">
              Reset all data?
            </Text>
            <Text className="text-muted-foreground text-center text-sm leading-5">
              This permanently deletes all your transactions, accounts, budgets, loans, contacts,
              tags and custom categories, then restores the default categories. Your login and
              profile stay intact. This cannot be undone.
            </Text>
          </View>

          <View className="flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={isResetting}
              onPress={() => setConfirmOpen(false)}
            >
              <Text>Cancel</Text>
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              loading={isResetting}
              onPress={handleConfirmReset}
            >
              <Text>Reset all</Text>
            </Button>
          </View>
        </View>
      </BottomSheet>
    </Screen>
  )
}
