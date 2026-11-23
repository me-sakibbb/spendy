# 2. Asset Sources (Wallets)

Release: `MVP` · Status: Partial (F4, F5 done; F6, F7 partial)

Where the money lives: cash, mobile wallets, banks and exchanges, shown on the Money tab.

## Features

### F4. Account types and multiple accounts `MVP` · Done

Spec:

- Types: Cash, Mobile wallet (bKash, Nagad, Rocket), Bank, Crypto exchange (Binance), Stocks (US & DSE), Virtual card (USD or BDT), Transit card (Rapid Pass · BDT), Custom
- Multiple accounts per type (several banks, home cash vs pocket cash)
- Icon, color and display order per account

As built: add from a catalog template (Cash, bKash, Nagad, Rocket, Bank account, Binance, Stocks,
Virtual card, Transit card) or Custom (custom: cash/mobile_wallet/bank/virtual_card/transit_card/custom
in BDT/USD); Virtual card and Stocks templates let you pick USD or BDT on creation; edit name, icon,
color and net worth inclusion; reorder mode on the Money tab (`reorder_accounts`). Icons are lucide
names from `ICON_NAMES` (never rename them).

### F5. Balance management `MVP` · Done

Spec:

- Opening balance on creation
- Archive an account (history is kept)
- Reconcile / adjust balance to match reality (creates an adjustment entry)

As built: opening balance, type and currency are fixed after creation (guard trigger).
Archive/restore and soft-delete from the account detail; archived accounts leave net worth and
are listed at `/accounts/archived`; deleted accounts are soft-deleted (`deleted_at`) with an Undo
toast while preserving past transactions in Activity/reports as "Deleted account". Reconcile
writes one `adjustment` row valued at the latest rate.

### F6. Net worth dashboard `MVP` · Partial

Spec:

- Total across all accounts, with per-account balances
- Crypto valued at live prices (full valuation arrives with F33)
- Net worth = account balances + money owed to you (receivables) - money you owe (payables)
- Lending or borrowing never changes net worth, only moves value between accounts and receivables/payables

As built: Money tab hero shows the BDT net worth of active accounts with `include_in_net_worth`
plus open loan receivables minus payables (with an Accounts / Owed to you / You owe breakdown);
fiat via latest FX, USDT as 1 USD.

Missing: per-coin crypto valuation (F33).

### F7. Admin-managed asset source templates `MVP` · Partial

Spec:

- Users add accounts by picking from a catalog the admin maintains
- Template defines name, type, icon and default fee rules
- Users can still create a custom account

As built: users pick from `asset_templates` (seeded) or create a custom account; templates link to
their fee presets (F17).

Missing: admin editing of the catalog (F31, [10-admin.md](10-admin.md)).

## Data

- [4.2 Reference data](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `assets`, `asset_templates`, `fx_rates`, `crypto_prices`.
- [4.3 Accounts and categories](../system-design.md#43-accounts-and-categories): `accounts`,
  `account_balances` (trigger-maintained cache).
- RPCs: `create_account`, `reorder_accounts`, `reconcile_account`; helpers `to_base`,
  `base_rate`, `to_base_at`.
- Job: `refresh-rates` Edge Function, called by pg_cron with a shared secret
  ([8. Background jobs](../system-design.md#8-background-jobs-pg_cron--edge-functions)).

## Code

| Where                                            | What                                 |
| ------------------------------------------------ | ------------------------------------ |
| `packages/core/src/accounts.ts`, `net-worth.ts`  | Types, schemas, net worth math       |
| `packages/core/src/money.ts`, `bdt.ts`           | Minor units, parsing, BDT formatting |
| `packages/app/src/features/accounts/`            | Money tab, add/edit/detail/reconcile |
| `packages/app/src/features/catalog/hooks.ts`     | Templates and fee presets            |
| `supabase/migrations/*_wallets_ledger_rates.sql` | Accounts, balances, ledger, rates    |
| `supabase/functions/refresh-rates/`              | FX and crypto price refresh          |

Routes: `/money` (tab), `/accounts/new`, `/accounts/archived`, `/accounts/[id]`,
`/accounts/[id]/edit`, `/accounts/[id]/reconcile`.

## Decisions

- 2026-10-25: Ledger core (transactions, account_balances) built with wallets.
- 2026-10-25: Opening balance, type and currency fixed after creation; reconcile instead.
- 2026-10-25: Archived accounts are left out of net worth.
- 2026-10-25: USDT valued as 1 USD; FX from open.er-api.com, prices from Binance.
- 2026-10-25: BDT shown with lakh/crore grouping; other assets international grouping.
- Crypto (F33, F34, F36) moved into the MVP (architecture.md, "Crypto").
- 2026-11-23: Account deletion soft-deletes the account only (with confirm dialog + Undo toast on
  Account detail, active or archived), keeping past transactions intact as "Deleted account".
- 2026-11-23: Added Stocks (`stock_broker`, US USD + DSE BDT full portfolio), Virtual card
  (`virtual_card`, user chooses USD or BDT on creation), and Transit card (`transit_card`, BDT
  prepaid balance for Rapid Pass / MRT Pass).

## Open questions

- F6: Should net worth show a breakdown by account type or currency once loans and crypto land?
