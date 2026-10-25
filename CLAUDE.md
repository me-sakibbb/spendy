# Spendy

Personal finance app (BDT + USD) that answers "what can I still spend today?". Web (Next.js) and Android (Expo) share screens, components and logic.

- Feature spec: [docs/spendy-features.md](docs/spendy-features.md) (feature IDs F1-F52, tech requirements T1-T7)
- Architecture decisions: [docs/architecture.md](docs/architecture.md). Read it before adding dependencies or new packages.
- System design (data model, ledger rules, sync, jobs): [docs/system-design.md](docs/system-design.md). Migrations must follow it.
- Visual design (Midnight Mint tokens and rules): [docs/design.md](docs/design.md).

## Commands (run from repo root)

```bash
pnpm install
pnpm dev:web        # Next.js on :3000 (webpack)
pnpm dev:mobile     # Expo dev server (Android dev build)
pnpm lint | pnpm typecheck | pnpm test | pnpm build
pnpm format
pnpm db:new <name>  # new SQL migration in supabase/migrations
pnpm db:push        # apply migrations to the linked Supabase project
pnpm db:types       # regenerate packages/supabase/src/database.types.ts
```

## Rules

- Put UI in `packages/ui` and screens in `packages/app` so both apps use them. App folders only hold routing, providers and platform glue.
- `packages/core` stays pure TypeScript: no React, React Native or platform APIs.
- Money is bigint minor units, never floats. Day/month math uses `APP_TIMEZONE` (Asia/Dhaka).
- Every table gets RLS. AI keys and the service role key stay server-side.
- Add mobile dependencies with `npx expo install <pkg>` from `apps/mobile` (SDK-matched versions).
- Next 16 and Expo SDK 58 have breaking changes from older versions. Check `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md` and the versioned docs before using their APIs.
- Run `pnpm lint && pnpm typecheck && pnpm test` before calling a task done.
