import { ENTRY_KIND_LABELS, ENTRY_KINDS, resolveCategoryAccount, type EntryKind } from '@spendy/core'
import {
  AccountMark,
  BottomSheet,
  Choice,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { useMemo, useState } from 'react'
import { View } from 'react-native'

import type { Category } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { useAccounts } from '../accounts/hooks'
import { useCategories, useSetCategoryDefaultAccount } from '../categories/hooks'
import { useCategoryRecentAccounts } from '../transactions/hooks'

const KIND_OPTIONS = ENTRY_KINDS.map((value) => ({
  value,
  label: ENTRY_KIND_LABELS[value],
}))

/** Associate default accounts with categories. Route /settings/category-accounts on both apps. */
export function CategoryAccountsScreen() {
  const router = useAppRouter()
  const [kind, setKind] = useState<EntryKind>('expense')
  const [editing, setEditing] = useState<Category | null>(null)

  const categories = useCategories()
  const accounts = useAccounts()
  const recent = useCategoryRecentAccounts()
  const setDefaultAccount = useSetCategoryDefaultAccount()

  const liquidAccounts = useMemo(
    () => (accounts.data ?? []).filter((a) => !a.archived && a.isLiquid),
    [accounts.data],
  )
  const accountById = useMemo(
    () => new Map(liquidAccounts.map((a) => [a.id, a])),
    [liquidAccounts],
  )
  const eligibleIds = useMemo(
    () => new Set(liquidAccounts.map((a) => a.id)),
    [liquidAccounts],
  )

  const groups = categories.data?.groups[kind] ?? []
  const isPending = categories.isPending || accounts.isPending
  const isError = categories.isError || accounts.isError

  const subtitleFor = (cat: Category): string => {
    if (cat.defaultAccountId) {
      const explicit = accountById.get(cat.defaultAccountId)
      if (explicit) return explicit.name
    }
    if (categories.data) {
      const resolved = resolveCategoryAccount({
        categoryId: cat.id,
        categories: categories.data.byId,
        eligibleAccountIds: eligibleIds,
        recentByCategory: recent.data ?? new Map(),
      })
      if (resolved) {
        const acct = accountById.get(resolved.accountId)
        if (acct) return `Auto · ${acct.name}`
      }
    }
    return 'Auto (from history)'
  }

  const pick = (accountId: string | null) => {
    if (!editing) return
    setDefaultAccount.mutate({ categoryId: editing.id, accountId })
    setEditing(null)
  }

  return (
    <Screen className="gap-5">
      <ScreenHeader title="Default accounts" onBack={() => router.back(ROUTES.settings)} />

      <Text className="text-muted-foreground text-sm">
        Pick a default account for a category. Unset categories automatically use the last account
        from past transactions.
      </Text>

      <SegmentedControl
        label="Category kind"
        options={KIND_OPTIONS}
        value={kind}
        onChange={setKind}
      />

      {isPending ? (
        <LoadingBlock />
      ) : isError ? (
        <RetryBlock
          message="Couldn't load categories or accounts."
          onRetry={() => {
            void categories.refetch()
            void accounts.refetch()
          }}
        />
      ) : (
        <View className="gap-4">
          {groups.map(({ parent, children }) => (
            <View key={parent.id} className="gap-2">
              <ListRow
                title={parent.name}
                subtitle={subtitleFor(parent)}
                leading={<AccountMark icon={parent.icon} color={parent.color} />}
                trailing={<Icon name="chevron-right" size={16} className="text-muted-foreground" />}
                onPress={() => setEditing(parent)}
              />
              {children.length > 0 ? (
                <View className="gap-2 pl-4">
                  {children.map((child) => (
                    <ListRow
                      key={child.id}
                      title={child.name}
                      subtitle={subtitleFor(child)}
                      leading={<AccountMark icon={child.icon} color={child.color} />}
                      trailing={
                        <Icon name="chevron-right" size={16} className="text-muted-foreground" />
                      }
                      onPress={() => setEditing(child)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      )}

      <BottomSheet
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        label={editing ? `Default account for ${editing.name}` : 'Default account'}
      >
        {editing ? (
          <View className="gap-3">
            <Text role="heading" className="text-lg font-semibold tracking-tight">
              {editing.name}
            </Text>
            <Choice
              title="Auto (from history)"
              description="Uses the most recent account from this or similar categories"
              selected={editing.defaultAccountId === null}
              onPress={() => pick(null)}
            />
            {liquidAccounts.map((account) => (
              <Choice
                key={account.id}
                title={account.name}
                description={account.typeLabel}
                selected={editing.defaultAccountId === account.id}
                onPress={() => pick(account.id)}
              />
            ))}
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  )
}
