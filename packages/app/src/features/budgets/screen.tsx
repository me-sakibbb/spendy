import { Button, Icon, Screen, SegmentedControl, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { SectionHeader } from '../home/components'
import { RecurringPanel } from '../recurring'
import { ReportsView, useReportsScreen } from '../reports'
import { BudgetSheet, RolloverCard, SetupCard, SuggestionsSheet } from './components'
import {
  BUDGETS_TAB_VIEWS,
  useBudgetsScreen,
  useBudgetsTab,
  type BudgetsTabView,
  type UnbudgetedItem,
} from './hooks'
import { BudgetGrid, BudgetHero, StarterSuggestions, UnbudgetedList } from './overview'
import { useBudgetSheet } from './sheet-hooks'

type Tab = ReturnType<typeof useBudgetsTab>

/** Title, month switcher and the Budgets | Reports | Recurring switch, shared by all three views. */
function TabHeader({
  tab,
  action,
  showMonth = true,
}: {
  tab: Tab
  action?: ReactNode
  showMonth?: boolean
}) {
  return (
    <View className="gap-4">
      <AppTopBar title="Budgets" showMonth={showMonth} action={action} />
      <SegmentedControl<BudgetsTabView>
        label="Budgets, reports or recurring"
        options={BUDGETS_TAB_VIEWS}
        value={tab.view}
        onChange={tab.setView}
      />
    </View>
  )
}

/** Budget vs actual for the month (F18-F22, F25): hero, category tiles and what's not covered. */
function BudgetsPanel({ tab }: { tab: Tab }) {
  const screen = useBudgetsScreen()
  const { view } = screen
  const sheet = useBudgetSheet(screen.month, view?.suggestions ?? [])
  // Opens the sheet on the category, pre-filled with its suggestion when there is one.
  const setBudgetFor = (item: UnbudgetedItem) =>
    sheet.startEdit(item.categoryId, item.suggestedAmount ?? undefined)

  return (
    <Screen className="gap-6">
      <TabHeader
        tab={tab}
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
        <>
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
          <UnbudgetedList items={view.unbudgeted} onSet={setBudgetFor} />
        </>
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

          {view.hero ? (
            <BudgetHero
              view={view.hero}
              onEdit={() => sheet.startEdit(null)}
              onSetOverall={() => sheet.startEdit(null)}
            />
          ) : (
            <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
              <View className="flex-1 gap-0.5">
                <Text className="font-medium">No overall budget</Text>
                <Text className="text-muted-foreground text-sm">
                  Safe-to-spend needs an overall or category budget.
                </Text>
              </View>
              <Button size="sm" variant="secondary" onPress={() => sheet.startEdit(null)}>
                <Text>Set</Text>
              </Button>
            </View>
          )}

          <View className="gap-1">
            <SectionHeader title="Categories" actionLabel="Add" onAction={sheet.startAdd} />
            {view.rows.length === 0 ? (
              <View className="border-border items-center gap-2 rounded-lg border border-dashed px-4 py-6">
                <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
                  <Icon name="target" size={20} className="text-muted-foreground" />
                </View>
                <Text className="text-center font-medium">No category budgets yet</Text>
                <Text className="text-muted-foreground text-center text-sm">
                  Give your biggest categories a limit to see where the money goes.
                </Text>
                <Button size="sm" className="mt-1" onPress={sheet.startAdd}>
                  <Icon name="plus" size={16} className="text-primary-foreground" />
                  <Text className="ml-1">Add category budget</Text>
                </Button>
              </View>
            ) : (
              <BudgetGrid rows={view.rows} onEdit={(row) => sheet.startEdit(row.key)} />
            )}
          </View>

          <StarterSuggestions
            items={view.starterSuggestions}
            total={view.openSuggestions.length}
            disabled={screen.isSaving}
            onAccept={screen.acceptSuggestion}
            onEdit={(item) => sheet.startEdit(item.categoryId, item.amountBase)}
            onSeeAll={screen.openSuggestions}
          />

          <UnbudgetedList items={view.unbudgeted} onSet={setBudgetFor} />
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

/** Reports (F23, F24, F26) for the same month. */
function ReportsPanel({ tab }: { tab: Tab }) {
  const screen = useReportsScreen()
  return (
    <Screen className="gap-6" refreshing={screen.refreshing} onRefresh={screen.refresh}>
      <TabHeader tab={tab} />
      <ReportsView screen={screen} />
    </Screen>
  )
}

/** Recurring bills & income (F10). */
function RecurringTabPanel({ tab }: { tab: Tab }) {
  const router = useAppRouter()
  return (
    <Screen className="gap-5">
      <TabHeader
        tab={tab}
        showMonth={false}
        action={
          <IconButton
            icon="plus"
            label="New recurring"
            onPress={() => router.push(ROUTES.recurringNew)}
          />
        }
      />
      <RecurringPanel />
    </Screen>
  )
}

/**
 * Budgets tab. Route /budgets on both apps; /budgets?view=reports opens Reports and
 * /budgets?view=recurring opens Recurring (F10). Each view mounts only while shown.
 */
export function BudgetsScreen() {
  const tab = useBudgetsTab()
  if (tab.view === 'reports') return <ReportsPanel tab={tab} />
  if (tab.view === 'recurring') return <RecurringTabPanel tab={tab} />
  return <BudgetsPanel tab={tab} />
}
