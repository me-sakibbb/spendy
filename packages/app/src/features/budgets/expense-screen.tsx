import { Button, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import type { BudgetItem } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { OverallBudgetSheet } from './components'
import { formatBdtWhole, useBudgetsScreen, type UnbudgetedItem } from './hooks'
import { BudgetHero, PlannedItemsList, UnbudgetedList } from './overview'
import type { AddBudgetItemPreset } from './screen'
import { useOverallBudgetSheet } from './sheet-hooks'

/** Expense budget view & creation workspace (F18). Route /budgets/expense on both apps. */
export function ExpenseBudgetScreen() {
  const router = useAppRouter()
  const screen = useBudgetsScreen()
  const { view } = screen
  const overallSheet = useOverallBudgetSheet(screen.month, view?.suggestions ?? [])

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
      <View className="gap-0.5">
        <ScreenHeader title="Expense budget" onBack={() => router.back(ROUTES.budgets)} />
        <Text className="text-muted-foreground -mt-1 text-sm">{screen.monthLabel}</Text>
      </View>

      {screen.isPending ? (
        <LoadingBlock />
      ) : screen.isError || !view ? (
        <RetryBlock message="Couldn't load your budgets." onRetry={screen.refetch} />
      ) : view.isEmpty ? (
        <>
          <View className="border-border items-center gap-2 rounded-lg border border-dashed px-4 py-6">
            <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
              <Icon name="target" size={20} className="text-muted-foreground" />
            </View>
            <Text className="text-center font-medium">No budget items yet</Text>
            <Text className="text-muted-foreground text-center text-sm">
              Tap + to add your first planned expense or income for {screen.monthLabel}.
            </Text>
            <Button
              size="lg"
              className="mt-1 w-full"
              onPress={() => openAddItem({ kind: 'expense' })}
            >
              <Icon name="plus" size={18} className="text-primary-foreground" />
              <Text className="ml-1.5">Add planned transaction</Text>
            </Button>
          </View>
          <UnbudgetedList items={view.unbudgeted} onSet={setBudgetFor} />
        </>
      ) : (
        <>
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
                    ? 'Add planned expenses or set an overall cap for daily safe-to-spend.'
                    : 'Safe-to-spend needs an overall cap or planned expenses.'}
                </Text>
              </View>
              <Button size="sm" variant="secondary" onPress={() => overallSheet.startEdit()}>
                <Text>Set cap</Text>
              </Button>
            </View>
          )}

          <Button size="lg" onPress={() => openAddItem({ kind: 'expense' })}>
            <Icon name="plus" size={18} className="text-primary-foreground" />
            <Text className="ml-1.5">Add planned transaction</Text>
          </Button>

          {view.plannedItems.length > 0 ? (
            <PlannedItemsList items={view.plannedItems} onEdit={openEditItem} defaultExpanded />
          ) : (
            <View className="border-border items-center gap-2 rounded-lg border border-dashed px-4 py-6">
              <View className="bg-secondary h-11 w-11 items-center justify-center rounded-full">
                <Icon name="target" size={20} className="text-muted-foreground" />
              </View>
              <Text className="text-center font-medium">No planned items yet</Text>
              <Text className="text-muted-foreground text-center text-sm">
                Add planned expenses or income for {screen.monthLabel}.
              </Text>
            </View>
          )}

          <UnbudgetedList items={view.unbudgeted} onSet={setBudgetFor} />
        </>
      )}

      <OverallBudgetSheet sheet={overallSheet} />
    </Screen>
  )
}
