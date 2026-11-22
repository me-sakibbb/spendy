# 5. Transfers

Release: `MVP` · Status: Done (fee preset editing waits for F31)

Moving money between the user's own accounts, with fees such as bKash cash-out (Core 5 #2).

## Features

### F16. Transfers between accounts `MVP` · Done

Spec:

- Move money between any two of the user's accounts
- Not counted as income or spending in reports
- Edit and delete keep both account balances consistent

As built: Transfer mode in quick add. Written as one group (out leg, in leg, optional fee leg) by
`upsert_transfer`; delete/restore act on the whole group. Accounts in different currencies are
allowed: the user enters both sent and received amounts, each leg gets its own `base_amount`.
Note optional; no future dates. Activity shows one row per transfer (plus its fee row); editing
either opens the whole transfer.

### F17. Transfer fees `MVP` · Done

Spec:

- Fee types: fixed, percentage, tiered
- Presets such as bKash cash-out
- Fee is recorded as its own expense under "Fees & Charges"
- Fee presets come from the admin catalog (F31); users can override

As built: `fee_presets` seeded with bKash, Nagad and Rocket cash-out rates; the form offers the
From account's template's presets or a typed fee. Fee leg is a `fee` row on the From account in
the user's `fees` system category (counts as spending). Percentages are exact decimal strings.

Missing: admin editing of presets (F31).

## Data

- [4.2](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `fee_presets` and its params shape (`valid_fee_params`).
- [Ledger writes](../system-design.md#ledger-writes): `upsert_transfer`, `delete_transfer`,
  `restore_transfer`; `check_transfer_leg`, `resolve_rate_to_base`.

## Code

| Where                                      | What                               |
| ------------------------------------------ | ---------------------------------- |
| `packages/core/src/fees.ts`                | `transferFee`, preset schema       |
| `packages/app/src/features/transfers/`     | Transfer form hooks and components |
| `packages/app/src/features/add/screen.tsx` | Hosts the transfer mode            |
| `supabase/migrations/*_transfers_fees.sql` | Presets, transfer RPCs             |

Routes: `/add` (transfer mode), `/transactions/[id]` (edit).

## Decisions

- 2026-11-03: Transfers may cross currencies; user enters sent and received amounts.
- 2026-11-03: Transfer fee is a `fee` leg on the From account under Fees & Charges.
- 2026-11-03: Fee presets use decimal percentages; users pick a preset or type the fee.
- 2026-11-03: Transfer note is optional; transfers can't be future-dated.
- 2026-11-03: Activity shows one row per transfer plus its fee row; either edits all.

## Open questions

- None open.
