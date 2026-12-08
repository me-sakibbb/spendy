import { AccountMark, Button, Icon, ListRow, Screen, SegmentedControl, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { FormError } from '../auth/components'
import { LoansPanel } from '../loans'
import { ReceivablesPanel } from '../receivables'
import { AccountRow, IconButton, LoadingBlock, NetWorthCard, RetryBlock } from './components'
import {
  MONEY_TAB_VIEWS,
  useMoneyTab,
  useNetWorth,
  useReorderAccounts,
  type MoneyTabView,
} from './hooks'

/** Money tab (F4, F6, F27-F29): net worth, accounts and loans. Route /money on both apps. */
export function AccountsScreen() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const tab = useMoneyTab()
  const { data, isPending, isError, refetch } = useNetWorth()
  const active = data?.active ?? []
  const reorder = useReorderAccounts(active)

  return (
    <Screen className="gap-5">
      <AppTopBar
        title="Money"
        action={
          tab.view === 'accounts' && active.length > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={reorder.isReordering ? reorder.done : reorder.start}
            >
              <Text className="text-link font-semibold">
                {reorder.isReordering ? 'Done' : 'Reorder'}
              </Text>
            </Button>
          ) : null
        }
      />

      {isPending ? (
        <LoadingBlock />
      ) : isError || !data ? (
        <RetryBlock message="Couldn't load your accounts." onRetry={() => void refetch()} />
      ) : (
        <>
          <NetWorthCard
            totalLabel={data.totalLabel}
            accountsTotalLabel={data.accountsTotalLabel}
            liquidTotalLabel={data.liquidTotalLabel}
            nonLiquidTotalLabel={data.nonLiquidTotalLabel}
            receivablesLabel={data.receivablesLabel}
            payablesLabel={data.payablesLabel}
            hasLoanBalance={data.hasLoanBalance || tab.view === 'loans'}
            stocksValueLabel={data.stocksValueLabel}
            stocksPnlLabel={data.stocksPnlLabel}
            stocksPnlTone={data.stocksPnlTone}
            hasStockAccount={data.hasStockAccount}
            missingRates={data.missingRates}
            onPressLoans={tab.view === 'accounts' ? () => tab.setView('loans') : undefined}
          />

          <SegmentedControl<MoneyTabView>
            label="Accounts, receivables or loans"
            options={MONEY_TAB_VIEWS}
            value={tab.view}
            onChange={(next) => {
              haptics.tap()
              if (reorder.isReordering) reorder.done()
              tab.setView(next)
            }}
          />

          {tab.view === 'loans' ? (
            <LoansPanel />
          ) : tab.view === 'receivables' ? (
            <ReceivablesPanel />
          ) : (
            <>
              <View className="gap-2.5">
                <FormError message={reorder.error} />
                {reorder.isReordering
                  ? active.map((account, i) => (
                      <AccountRow
                        key={account.id}
                        account={account}
                        trailing={
                          <View className="flex-row gap-2">
                            <IconButton
                              icon="chevron-up"
                              label={`Move ${account.name} up`}
                              disabled={i === 0}
                              onPress={() => reorder.moveUp(account.id)}
                            />
                            <IconButton
                              icon="chevron-down"
                              label={`Move ${account.name} down`}
                              disabled={i === active.length - 1}
                              onPress={() => reorder.moveDown(account.id)}
                            />
                          </View>
                        }
                      />
                    ))
                  : data.groupedActive.map((entry) =>
                      entry.kind === 'single' ? (
                        <AccountRow
                          key={entry.account.id}
                          account={entry.account}
                          onPress={() => router.push(ROUTES.account(entry.account.id))}
                        />
                      ) : (
                        <ListRow
                          key={`group-${entry.group.type}`}
                          title={entry.group.title}
                          subtitle={`${entry.group.accounts.length} ${entry.group.accounts.length === 1 ? 'account' : 'accounts'}`}
                          leading={
                            <AccountMark icon={entry.group.icon} color={entry.group.color} />
                          }
                          onPress={() => router.push(ROUTES.accountGroup(entry.group.type))}
                          trailing={
                            <View className="flex-row items-center gap-2">
                              <Text className="font-semibold tabular-nums">
                                {entry.group.balanceLabel}
                              </Text>
                              <Icon
                                name="chevron-right"
                                size={16}
                                className="text-muted-foreground"
                              />
                            </View>
                          }
                        />
                      ),
                    )}
                {active.length === 0 ? (
                  <Text className="text-muted-foreground">
                    No active accounts. Add one to get started.
                  </Text>
                ) : null}
              </View>

              {!reorder.isReordering ? (
                <View className="gap-3">
                  <Button className="gap-2" onPress={() => router.push(ROUTES.accountNew)}>
                    <Icon name="plus" size={20} className="text-primary-foreground" />
                    <Text>Add account</Text>
                  </Button>
                  {data.archived.length > 0 ? (
                    <Button
                      variant="secondary"
                      onPress={() => router.push(ROUTES.accountsArchived)}
                    >
                      <Text>Archived ({data.archived.length})</Text>
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
        </>
      )}
    </Screen>
  )
}
