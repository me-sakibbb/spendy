import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { TradeForm } from './components'
import { useTradeEditor } from './form-hooks'

/** Crypto conversion / trade (F36). Route /crypto/convert on both apps. */
export function ConvertCryptoScreen() {
  const router = useAppRouter()
  const accountId = useSearchParam('account')
  const fromAsset = useSearchParam('from')
  const toAsset = useSearchParam('to')

  const editor = useTradeEditor(null, {
    accountId: accountId || undefined,
    fromAsset: fromAsset || undefined,
    toAsset: toAsset || undefined,
  })

  return (
    <TradeForm
      title={editor.isStockMode ? 'Buy / Sell stock' : 'Convert crypto'}
      onBack={() => router.back(accountId ? ROUTES.account(accountId) : ROUTES.money)}
      editor={editor}
    />
  )
}
