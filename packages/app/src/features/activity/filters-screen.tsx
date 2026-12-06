import { ACCOUNT_GROUP_META, type AccountType } from '@spendy/core'
import {
  AccountMark,
  Button,
  Chip,
  Field,
  Icon,
  Input,
  Screen,
  ScreenHeader,
  Text,
} from '@spendy/ui'
import { useState } from 'react'
import { View } from 'react-native'

import { DateTimeField } from '../../components/date-time-field'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useFilterEditor } from './filters-hooks'

/** Activity filters (F9): type, date range, accounts, categories, tags, amount in BDT. */
export function ActivityFiltersScreen() {
  const router = useAppRouter()
  const [tagQuery, setTagQuery] = useState('')
  const editor = useFilterEditor(tagQuery)
  const done = () => router.back(ROUTES.activity)

  return (
    <Screen
      className="gap-6"
      footer={
        <View className="flex-row gap-3">
          <Button variant="secondary" className="flex-1" onPress={editor.reset}>
            <Text>Reset</Text>
          </Button>
          <Button className="flex-1" onPress={done}>
            <Text>Show results</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader title="Filters" onBack={done} />

      <Field label="Type">
        <View className="flex-row flex-wrap gap-2">
          {editor.kindOptions.map(({ kind, label }) => (
            <Chip
              key={kind}
              label={label}
              selected={editor.state.kinds.includes(kind)}
              onPress={() => editor.toggleKind(kind)}
            />
          ))}
        </View>
      </Field>

      <Field label="Date range" hint={editor.range ? undefined : 'Showing the selected month.'}>
        {editor.range ? (
          <View className="gap-3">
            <DateTimeField
              label="From"
              mode="date"
              value={editor.range.from}
              displayValue={editor.range.fromLabel}
              onChange={editor.setRangeFrom}
              maximumDate={editor.today}
            />
            <DateTimeField
              label="To"
              mode="date"
              value={editor.range.to}
              displayValue={editor.range.toLabel}
              onChange={editor.setRangeTo}
              maximumDate={editor.today}
            />
            <Button variant="ghost" size="sm" className="self-start" onPress={editor.clearRange}>
              <Text className="text-link">Use the selected month</Text>
            </Button>
          </View>
        ) : (
          <Button variant="secondary" className="gap-2 self-start" onPress={editor.enableRange}>
            <Icon name="calendar" size={18} className="text-secondary-foreground" />
            <Text>Pick a custom range</Text>
          </Button>
        )}
      </Field>

      <Field label="Accounts">
        <View className="gap-3">
          {(() => {
            const byType = new Map<AccountType, typeof editor.accounts>()
            const order: AccountType[] = []
            for (const account of editor.accounts) {
              const list = byType.get(account.type) ?? []
              if (list.length === 0) order.push(account.type)
              list.push(account)
              byType.set(account.type, list)
            }
            return order.map((type) => (
              <View key={type} className="gap-1.5">
                <Text className="text-muted-foreground text-xs font-medium">
                  {ACCOUNT_GROUP_META[type].label}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {byType.get(type)!.map((account) => (
                    <Chip
                      key={account.id}
                      label={account.archived ? `${account.name} (archived)` : account.name}
                      selected={editor.state.accountIds.includes(account.id)}
                      onPress={() => editor.toggleAccount(account.id)}
                      leading={
                        <AccountMark
                          icon={account.icon}
                          color={account.color}
                          className="h-6 w-6 rounded-full"
                        />
                      }
                    />
                  ))}
                </View>
              </View>
            ))
          })()}
        </View>
      </Field>

      {(['expense', 'income'] as const).map((kind) => (
        <Field
          key={kind}
          label={kind === 'expense' ? 'Expense categories' : 'Income categories'}
          hint={kind === 'expense' ? 'A main category includes its subcategories.' : undefined}
        >
          <View className="flex-row flex-wrap gap-2">
            {editor.categoryGroups[kind].map(({ parent }) => (
              <Chip
                key={parent.id}
                label={parent.name}
                selected={editor.state.categoryIds.includes(parent.id)}
                onPress={() => editor.toggleCategory(parent.id)}
                leading={<Icon name={parent.icon} size={16} color={parent.color} />}
              />
            ))}
          </View>
        </Field>
      ))}

      <Field label="Tags">
        <View className="gap-2.5">
          <Input
            value={tagQuery}
            onChangeText={setTagQuery}
            placeholder="Search tags"
            aria-label="Search tags"
            autoCapitalize="none"
            className="h-12"
          />
          <View className="flex-row flex-wrap gap-2">
            {editor.tagOptions.map((tag) => (
              <Chip
                key={tag.id}
                label={`#${tag.name}`}
                selected={editor.isTagSelected(tag.id)}
                onPress={() => editor.toggleTag(tag)}
              />
            ))}
            {editor.tagOptions.length === 0 ? (
              <Text className="text-muted-foreground text-sm">No tags yet.</Text>
            ) : null}
          </View>
        </View>
      </Field>

      <Field label="Amount (BDT)" hint="Compared with each entry's value in BDT.">
        <View className="flex-row gap-3">
          <View className="flex-1 gap-1">
            <Input
              value={editor.state.minAmount}
              onChangeText={editor.setMinAmount}
              placeholder="Min"
              aria-label="Minimum amount"
              keyboardType="decimal-pad"
              inputMode="decimal"
              invalid={Boolean(editor.minAmountError)}
              className="h-12 tabular-nums"
            />
            {editor.minAmountError ? (
              <Text role="alert" className="text-destructive text-sm">
                {editor.minAmountError}
              </Text>
            ) : null}
          </View>
          <View className="flex-1 gap-1">
            <Input
              value={editor.state.maxAmount}
              onChangeText={editor.setMaxAmount}
              placeholder="Max"
              aria-label="Maximum amount"
              keyboardType="decimal-pad"
              inputMode="decimal"
              invalid={Boolean(editor.maxAmountError)}
              className="h-12 tabular-nums"
            />
            {editor.maxAmountError ? (
              <Text role="alert" className="text-destructive text-sm">
                {editor.maxAmountError}
              </Text>
            ) : null}
          </View>
        </View>
      </Field>
    </Screen>
  )
}
