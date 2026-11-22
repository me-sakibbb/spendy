---
name: db-migration
description: >-
  Writes and applies a Supabase SQL migration for Spendy that follows docs/system-design.md
  (RLS, bigint money, ledger rules, sync columns), then regenerates DB types. Use for any schema,
  RPC, trigger or policy change.
---

# Database migration

## 1. Design first

- Read the relevant parts of `docs/system-design.md` (4 data model, 4.4 ledger, 7 security,
  8 jobs). If the change isn't described there, update the doc first and confirm with the owner.
- Look at the latest migrations in `supabase/migrations/` for current function bodies before
  replacing one (`create or replace` must keep every earlier behavior).

## 2. Create the file

```bash
pnpm db:new <snake_case_name>
```

Start the file with a comment naming the feature IDs and the design sections it implements
(see `20261103220000_reports_insights.sql`).

## 3. Checklist

- **User tables** carry `id uuid` (client-generated), `user_id uuid default auth.uid()`,
  `created_at`, `updated_at`, `deleted_at`, `server_seq` (a `before insert or update` trigger
  calling `public.set_server_seq()`).
- **RLS enabled** on every new table. User tables: `user_id = (select auth.uid())` for each
  operation clients may do. Reference tables: select for `authenticated`, writes only when
  `public.is_admin()`. Server-only tables: no client write policies.
- **Money** is `bigint` minor units; rates `numeric(30,12)`. RPCs take money as `text`.
- **Ledger writes** go through `security invoker` RPCs, with last-write-wins on `updated_at`
  and soft deletes. Keep `account_balances` and `daily_totals`/`monthly_totals` triggers correct
  for every new transaction kind.
- **Time**: days/months computed `at time zone 'Asia/Dhaka'`.
- **Indexes** for every hot query path (see system-design 10).
- `grant execute` only to `authenticated` for client RPCs; revoke from `public`/`anon`.

## 4. Apply and regenerate

```bash
pnpm db:push
pnpm db:types
```

`db:push` changes the shared Supabase project. Ask before running it if the owner hasn't
approved this migration.

## 5. Verify

- `pnpm typecheck` (generated types changed).
- Add the decision rows to `docs/system-design.md` section 11 and the feature doc's "As built".
