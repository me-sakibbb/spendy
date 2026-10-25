# Spendy: Architecture Decisions

Decisions agreed on 2026-10-24 when the repo was initialized. The data model and runtime design are in [system-design.md](./system-design.md); the visual design is in [design.md](./design.md). Feature IDs (F1-F52, T1-T7) refer to [spendy-features.md](./spendy-features.md).

## Repo and tooling

| Area            | Decision                                                                   |
| --------------- | -------------------------------------------------------------------------- |
| Package manager | pnpm (workspaces, `nodeLinker: hoisted` for React Native)                  |
| Orchestration   | Turborepo                                                                  |
| Node            | 24 LTS (`.nvmrc`)                                                          |
| TypeScript      | ~6.0 (version Expo SDK 58 ships with), strict + `noUncheckedIndexedAccess` |
| Lint / format   | ESLint (flat config, `@spendy/config/eslint`) + Prettier                   |
| Tests           | Vitest (packages, web), jest-expo (mobile). Playwright E2E later.          |
| CI              | GitHub Actions: format, lint, typecheck, test, build                       |
| Package scope   | `@spendy/*`                                                                |

## Layout

```
apps/web        Next.js 16 App Router. Mobile-first PWA. Hosts /admin (F31, F32) and API route handlers.
apps/mobile     Expo SDK 58 + Expo Router, dev builds, Android only (com.spendy.app).
packages/app    Shared screens/features (Solito). Both apps' routes just mount these.
packages/ui     Shared components (react-native-reusables style) + design tokens (global.css).
packages/core   Pure TS domain logic: types, Zod schemas, money math, budgets. No React/RN.
packages/supabase  Typed supabase-js client factory + generated DB types.
packages/config    tsconfig bases, ESLint config, Tailwind preset.
supabase/       Supabase CLI: config, SQL migrations, Edge Functions.
```

## UI: write once, run on web and Android

- Components and screens are written with React Native primitives + NativeWind (Tailwind v3) classes.
- Web renders them via react-native-web; Tailwind classes become real CSS classes (no runtime styles).
- Design tokens are CSS variables in `packages/ui/src/global.css`, mapped by `@spendy/config/tailwind`. Dark mode via the `dark` class.
- Web is **mobile-first**: primarily used from phone browsers and as an installed PWA.

## Data and backend

- Supabase cloud project (no local Docker stack). Schema changes are SQL migrations in `supabase/migrations`, applied with `pnpm db:push`. Types via `pnpm db:types`.
- Data access: supabase-js with generated types. RLS on every table (F3, T3).
- Admin role: JWT custom claim set by a Supabase custom access token hook; RLS checks `auth.jwt()`.
- Server logic is split:
  - Supabase Edge Functions: DB-adjacent jobs (recurring transactions, reminders, rollover prompts, push fan-out), triggered by **pg_cron**.
  - Next.js route handlers (Vercel): AI calls, price/FX proxies, anything needing Node.
- AI: Google Gemini API (AI Studio key), server-side only (T3). Free tier may use prompts to improve Google products; review before launch (T7).

## Offline (F12)

- Mobile only. Web is online-only.
- Local store: **expo-sqlite + Drizzle**. Client UUIDs, pending-changes queue, soft deletes.
- Conflicts: last write wins **per row**, by `updated_at`.

## Money, currency and time

- Money is stored as **bigint minor units** with a per-currency scale (BDT/USD 2, BTC 8, others per asset). Never floats (T1). Works natively in Postgres `bigint` and SQLite `INTEGER`.
- Base currency BDT. **USD is in the MVP**: USD-denominated accounts, USD transactions, and a BDT/USD display toggle.
- A USD transaction stores the FX rate used at transaction time; budgets and reports use that BDT value.
- FX: a free, keyless USD/BDT API, cached server-side, with manual override per entry.
- Timezone fixed to **Asia/Dhaka** for every day/month boundary.
- Budget month is the calendar month. Safe-to-spend = remaining budget / days left **including today**.

## Crypto (moved into MVP)

F33 (holdings per coin + live price), F34 (average-cost P&L) and F36 (conversions) are MVP. Prices come from the Binance public API, cached.

## Auth and devices

- Email/password + Google sign-in (Supabase Auth).
- App lock (F2): biometrics/PIN. A forgotten PIN means signing out and logging in again with the password.
- Push: Expo Push (FCM) on Android, plus Web Push for the PWA.
- Voice input for F11 is MVP (on-device speech-to-text).
- Phone contact import (F27) is Android only; web adds contacts manually.

## Known constraints

- **Webpack, not Turbopack**, for apps/web (`next dev/build --webpack`): Turbopack in Next 16.4 doesn't apply `.web.js` resolution inside node_modules (e.g. react-native-safe-area-context), so the native code path gets bundled. Revisit on Next upgrades.
- NativeWind's Tailwind CLI uses postcss-import, which can't resolve package `exports`, so `apps/mobile/src/global.css` imports the shared tokens by relative path.
- Next.js reads `jsxImportSource` from the app's own tsconfig only (not `extends`), so `apps/web/tsconfig.json` sets it explicitly.
