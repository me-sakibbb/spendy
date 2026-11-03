import { Button, Icon, Screen, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { BudgetRow, BudgetSheet, RolloverCard, SetupCard, SuggestionsSheet } from './components'
import { useBudgetsScreen } from './hooks'
import { useBudgetSheet } from './sheet-hooks'

/** Budgets tab (F18-F22, budget vs actual F25). Route /budgets on both apps. */
export function BudgetsScreen() {
  const screen = useBudgetsScreen()
  const { view } = screen
  const sheet = useBudgetSheet(screen.month, view?.suggestions ?? [])

  return (
    <Screen className="gap-6">
      <AppTopBar
        title="Budgets"
        showMonth
        action={
          view && !view.isEmpty && view.openSuggestions.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Budget suggestions"
              onPress={screen.openSuggestions}
            >
              <Icon name="sparkles" size={18} className="text-link" />
              <Text className="text-link ml-1 font-semibold">Suggest</Text>
            </Button>
          ) : null
        }
      />

      {screen.isPending ? (
        <LoadingBlock />
      ) : screen.isError || !view ? (
        <RetryBlock message="Couldn't load your budgets." onRetry={screen.refetch} />
      ) : view.isEmpty ? (
        <SetupCard
          monthLabel={screen.monthLabel}
          prevMonthLabel={screen.prevMonthLabel}
          copyCount={view.copyable.length}
          suggestionCount={view.openSuggestions.length}
          disabled={screen.isSaving}
          onCopy={screen.copyLastMonth}
          onSuggestions={screen.openSuggestions}
          onBlank={() => sheet.startEdit(null)}
        />
      ) : (
        <>
          {view.rollover.length > 0 ? (
            <RolloverCard
              prevMonthLabel={screen.prevMonthLabel}
              items={view.rollover}
              disabled={screen.isDeciding}
              onDecide={screen.decideRollover}
              onSkipAll={screen.skipAllRollovers}
            />
          ) : null}

          <View className="gap-2.5">
            {view.overall ? (
              <BudgetRow row={view.overall} onPress={() => sheet.startEdit(null)} />
            ) : (
              <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
                <View className="flex-1 gap-0.5">
                  <Text className="font-medium">No overall budget</Text>
                  <Text className="text-muted-foreground text-sm">
                    {view.topLevelLimitLabel
                      ? `Safe-to-spend uses your category budgets (${view.topLevelLimitLabel}).`
                      : 'Safe-to-spend needs an overall or category budget.'}
                  </Text>
                </View>
                <Button size="sm" variant="secondary" onPress={() => sheet.startEdit(null)}>
                  <Text>Set</Text>
                </Button>
              </View>
            )}
          </View>

          <View className="gap-2.5">
            <Text role="heading" className="text-base font-semibold">
              Categories
            </Text>
            {view.rows.length === 0 ? (
              <Text className="text-muted-foreground">No category budgets this month.</Text>
            ) : (
              view.rows.map((row) => (
                <BudgetRow key={row.budget.id} row={row} onPress={() => sheet.startEdit(row.key)} />
              ))
            )}
            <Button variant="secondary" onPress={sheet.startAdd}>
              <Icon name="plus" size={18} className="text-foreground" />
              <Text className="ml-1">Add category budget</Text>
            </Button>
          </View>
        </>
      )}

      <SuggestionsSheet
        open={screen.suggestionsOpen}
        onClose={screen.closeSuggestions}
        items={view?.openSuggestions ?? []}
        disabled={screen.isSaving}
        onAccept={(item) => screen.acceptSuggestion(item)}
        onEdit={(item) => {
          screen.closeSuggestions()
          sheet.startEdit(item.categoryId, item.amountBase)
        }}
        onIgnore={(item) => screen.ignoreSuggestion(item.categoryId)}
        onAcceptAll={screen.acceptAllSuggestions}
      />
      <BudgetSheet sheet={sheet} />
    </Screen>
  )
}
