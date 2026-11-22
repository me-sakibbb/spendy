import { initials } from '@spendy/core'
import { AccountMark, Avatar, Button, Icon, ListRow, Screen, ScreenHeader, Text } from '@spendy/ui'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useSignOut } from '../auth/hooks'
import { useSession } from '../auth/session'
import { useProfile } from '../profile/hooks'

/**
 * Profile and settings, opened from the top-bar avatar. Route /settings, outside the tabs.
 * Recurring, contacts, export and app lock rows join with their features.
 */
export function SettingsScreen() {
  const router = useAppRouter()
  const name = useProfile().data?.display_name
  const email = useSession().session?.user.email
  const { signOut, isPending } = useSignOut()

  return (
    <Screen className="gap-6">
      <ScreenHeader title="Settings" onBack={() => router.back(ROUTES.home)} />
      <ListRow
        title={name ?? 'Your profile'}
        subtitle={email}
        leading={<Avatar initials={initials(name)} />}
      />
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
      <Button variant="secondary" onPress={signOut} loading={isPending}>
        <Text>Sign out</Text>
      </Button>
    </Screen>
  )
}
