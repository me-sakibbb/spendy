# Spendy

Personal finance app (BDT + USD) that answers "what can I still spend today?". Web (Next.js) and Android (Expo) share screens, components and logic.

This file is the shared instruction set for every coding agent (Claude Code reads it through `CLAUDE.md`, Antigravity reads it directly). Edit rules here, not in tool-specific files.

## Where things are documented

| Need                                         | Read                                                   |
| -------------------------------------------- | ------------------------------------------------------ |
| What to build, per feature, and its status   | [docs/features/](docs/features/README.md) (F1-F52)     |
| Stack decisions; before adding dependencies  | [docs/architecture.md](docs/architecture.md)           |
| Data model, ledger rules, sync, jobs, AI     | [docs/system-design.md](docs/system-design.md)         |
| Colors, type, spacing (Midnight Mint)        | [docs/design.md](docs/design.md)                       |
| Next 16 / Expo SDK 58 specifics              | `apps/web/AGENTS.md`, `apps/mobile/AGENTS.md`          |
| Step-by-step workflows (skills)              | `.agents/skills/*/SKILL.md` (see "Skills" below)       |

Start any feature work from its file in `docs/features/`. Migrations must follow `docs/system-design.md`; change that document first when the design changes.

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
pnpm agents:sync    # copy .agents/skills to .claude/skills after editing a skill
pnpm release        # push to origin, deploy web via Vercel CLI (VERCEL_TOKEN), then build Android APK or push OTA (EXPO_TOKEN) (--dry-run, --force-apk, --force-ota, --bump minor, --skip-web, --skip-mobile)
```

## Layout

```
apps/web          Next.js routes, providers, API route handlers (/api/*). Routes only mount screens.
apps/mobile       Expo Router routes and native glue. Routes only mount screens.
packages/app      Shared screens + hooks, one folder per feature: src/features/<feature>/
packages/ui       Shared components and design tokens (global.css)
packages/core     Pure TS domain logic: Zod schemas, money math, budgets, dates
packages/supabase Typed client + generated DB types
supabase/         SQL migrations, Edge Functions, email templates
```

## Rules

Architecture

- Put UI in `packages/ui` and screens in `packages/app` so both apps use them. App folders only hold routing, providers and platform glue.
- `packages/core` stays pure TypeScript: no React, React Native or platform APIs.
- Screens never fetch data or do heavy processing. Data fetching and derivation live in hooks (`packages/app/src/features/<feature>/hooks.ts`), which go through the `Ledger` interface (`packages/app/src/data/ledger.ts`) and TanStack Query keys in `packages/app/src/lib/query-keys.ts`.
- Long lists use server-side pagination (keyset, like `list_transactions`).
- Follow DRY: reuse existing components, hooks and core helpers before writing new ones.

Money, time and data

- Money is bigint minor units, never floats. Day/month math uses `APP_TIMEZONE` (Asia/Dhaka).
- Every table gets RLS. AI keys and the service role key stay server-side.

Platforms

- Add mobile dependencies with `npx expo install <pkg>` from `apps/mobile` (SDK-matched versions).
- Next 16 and Expo SDK 58 have breaking changes from older versions. Check `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md` and the versioned docs before using their APIs.
- Shipping Android updates: when the owner asks for an updated APK / mobile update, use EAS Update OTA (`npx eas-cli update --platform android --channel preview --environment preview --message "<summary>"` from `apps/mobile`) for JS/asset-only changes. Only rebuild the APK (`npx eas-cli build --profile preview --platform android --non-interactive` from `apps/mobile`) when native dependencies, Expo SDK, or `app.json` plugins/permissions/native config changed — and bump `version` in `apps/mobile/app.json` first (`runtimeVersion` uses `appVersion`).

Working with the owner

- Always ask clarifying questions before implementing a feature. Never guess or invent requirements; when in doubt, ask. If the owner says "choose the best", pick one option, justify it in a line, and record it in the docs.
- Record every product or technical decision: in the feature's doc under "Decisions", and in `docs/system-design.md` section 11 (or `docs/architecture.md`) when it affects the data model or stack.
- Never commit unless asked (when committing, `.githooks/pre-commit` auto-formats staged files with Prettier; you can also run `pnpm format`).
- For feature work or substantial changes, run `pnpm lint && pnpm typecheck && pnpm test` before calling a task done, then update the feature doc's status and "As built" notes. For minor edits/small tasks, skip running `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.

## Skills

Shared step-by-step workflows live in `.agents/skills/<name>/SKILL.md` (the source). `pnpm agents:sync` copies them to `.claude/skills/` for Claude Code; never edit the copies. In both tools they run as `/<name>`.

| Skill               | Use it to                                                                 |
| ------------------- | ------------------------------------------------------------------------- |
| `implement-feature` | Build a feature end to end from its doc in `docs/features/`               |
| `db-migration`      | Write and apply a Supabase migration that follows `system-design.md`      |
| `new-screen`        | Add a shared screen in `packages/app` plus its web and Android routes     |
| `verify`            | Run lint, typecheck and tests and fix failures before reporting done      |
