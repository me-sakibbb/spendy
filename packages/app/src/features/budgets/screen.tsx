import type { EntryKind } from '@spendy/core'
import { Button, Icon, Screen, SegmentedControl, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import type { BudgetItem } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { SectionHeader } from '../home/components'
import { RecurringPanel } from '../recurring'
import { ReportsView, useReportsScreen } from '../reports'
import {
  CategoryBudgetSheet,
  OverallBudgetSheet,
  RolloverCard,
  SetupCard,
  SuggestionsSheet,
} from './components'
import {
  BUDGETS_TAB_VIEWS,
  formatBdtWhole,
  useBudgetsScreen,
  useBudgetsTab,
  type BudgetsTabView,
  type UnbudgetedItem,
} from './hooks'
import {
  BudgetGrid,
  BudgetHero,
  IncomeBudgetGrid,
  StarterSuggestions,
  UnbudgetedList,
} from './overview'
import { useCategoryBreakdownSheet, useOverallBudgetSheet } from './sheet-hooks'

type Tab = ReturnType<typeof useBudgetsTab>

/** Title, month switcher and the Budgets | Reports | Recurring switch, shared by all three views. */
function TabHeader({
  tab,
  action,
  showMonth = true,
  allowFutureMonth,
}: {
  tab: Tab
  action?: ReactNode
  showMonth?: boolean
  allowFutureMonth?: boolean
}) {
  return (
    <View className="gap-4">
      <AppTopBar
        title="Budgets"
        showMonth={showMonth}
        allowFutureMonth={allowFutureMonth}
        action={action}
      />
      <SegmentedControl<BudgetsTabView>
        label="Budgets, reports or recurring"
        options={BUDGETS_TAB_VIEWS}
        value={tab.view}
        onChange={tab.setView}
      />
    </View>
  )
}

export type AddBudgetItemPreset = {
  kind?: EntryKind
  categoryId?: string
  amountBase?: bigint
}

/** Budget vs actual for the month (F18-F22, F25): hero, category tiles and planned items. */
function BudgetsPanel({ tab }: { tab: Tab }) {
  const router = useAppRouter()
  const screen = useBudgetsScreen()
  const { view } = screen
  const overallSheet = useOverallBudgetSheet(screen.month, view?.suggestions ?? [])
  const categorySheet = useCategoryBreakdownSheet(view?.rows ?? [], view?.incomeRows ?? [])

  const openAddItem = (preset?: AddBudgetItemPreset) => router.push(ROUTES.budgetsItemNew(preset))
  const openEditItem = (item: BudgetItem) => router.push(ROUTES.budgetsItemNew({ itemId: item.id }))
  const setBudgetFor = (item: UnbudgetedItem) =>
    openAddItem({
      kind: 'expense',
      categoryId: item.categoryId,
      amountBase: item.suggestedAmount ?? undefined,
    })

  return (
    <Screen className="gap-6">
      <TabHeader
        tab={tab}
        allowFutureMonth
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
            copyCount={view.copyCount}
            suggestionCount={view.openSuggestions.length}
            disabled={screen.isSaving}
            onCreateFromScratch={() => router.push(ROUTES.budgetsExpense)}
            onCopy={screen.copyLastMonth}
            onSuggestions={screen.openSuggestions}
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
              onEdit={() => overallSheet.startEdit()}
              onSetOverall={() => overallSheet.startEdit()}
            />
          ) : (
            <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
              <View className="flex-1 gap-0.5">
                <Text className="font-medium">
                  {view.plannedIncome > 0n
                    ? `Planned income: +${formatBdtWhole(view.plannedIncome)}`
                    : 'No spending budget yet'}
                </Text>
                <Text className="text-muted-foreground text-sm">
                  {view.plannedIncome > 0n
                    ? 'Log planned expenses or set an overall cap for daily safe-to-spend.'
                    : 'Safe-to-spend needs an overall cap or planned expenses.'}
                </Text>
              </View>
              <Button size="sm" variant="secondary" onPress={() => overallSheet.startEdit()}>
                <Text>Set cap</Text>
              </Button>
            </View>
          )}

          <View className="gap-1">
            <SectionHeader
              title="Expense budgets"
              actionLabel="View"
              onAction={() => router.push(ROUTES.budgetsExpense)}
            />
            {view.rows.length === 0 && view.unbudgeted.length === 0 ? (
              <View className="border-border items-center gap-2 rounded-lg border border-dashed px-4 py-6">
                <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
                  <Icon name="target" size={20} className="text-muted-foreground" />
                </View>
                <Text className="text-center font-medium">No category budgets yet</Text>
                <Text className="text-muted-foreground text-center text-sm">
                  Add planned expenses to automatically build your category limits.
                </Text>
                <Button size="sm" className="mt-1" onPress={() => openAddItem({ kind: 'expense' })}>
                  <Icon name="plus" size={16} className="text-primary-foreground" />
                  <Text className="ml-1">Add planned expense</Text>
                </Button>
              </View>
            ) : (
              <BudgetGrid
                rows={view.rows}
                unbudgeted={view.unbudgeted}
                onSetUnbudgeted={setBudgetFor}
                onEdit={(row) => {
                  if (row.key) categorySheet.openExpense(row.key)
                }}
              />
            )}
          </View>

          {view.incomeRows.length > 0 ? (
            <View className="gap-1">
              <SectionHeader
                title="Planned income"
                actionLabel="Add"
                onAction={() => openAddItem({ kind: 'income' })}
              />
              <IncomeBudgetGrid
                rows={view.incomeRows}
                onSelect={(row) => categorySheet.openIncome(row.categoryId)}
              />
            </View>
          ) : null}

          <StarterSuggestions
            items={view.starterSuggestions}
            total={view.openSuggestions.length}
            disabled={screen.isSaving}
            onAccept={screen.acceptSuggestion}
            onEdit={(item) =>
              openAddItem({
                kind: 'expense',
                categoryId: item.categoryId ?? undefined,
                amountBase: item.amountBase,
              })
            }
            onSeeAll={screen.openSuggestions}
          />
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
          if (item.categoryId === null) {
            overallSheet.startEdit(item.amountBase)
          } else {
            openAddItem({
              kind: 'expense',
              categoryId: item.categoryId,
              amountBase: item.amountBase,
            })
          }
        }}
        onIgnore={(item) => screen.ignoreSuggestion(item.categoryId)}
        onAcceptAll={screen.acceptAllSuggestions}
      />
      <OverallBudgetSheet sheet={overallSheet} />
      <CategoryBudgetSheet
        sheet={categorySheet}
        onAddItem={(kind, categoryId) => {
          categorySheet.close()
          openAddItem({ kind, categoryId })
        }}
        onEditItem={(item) => {
          categorySheet.close()
          openEditItem(item)
        }}
      />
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
