# Spendy: Architecture Decisions

Decisions agreed on 2026-10-24 when the repo was initialized. The data model and runtime design are in [system-design.md](./system-design.md); the visual design is in [design.md](./design.md). Feature IDs (F1-F52, T1-T7) refer to [features/](./features/README.md).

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
packages/app    Shared screens/features and hooks. Both apps' routes just mount these.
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
- AI: Google Gemini API (AI Studio key) for insights and complex tasks, and Groq free tier (`GROQ_API_KEY`, `qwen/qwen3.8-27b`) for lightweight auto-categorization (F15); all keys server-side only (T3). Free tiers may use prompts to improve provider products; review before launch (T7).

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

## Shared app layer (decided 2026-10-25, with F1)

- **Data hooks:** TanStack Query on both apps. Screens never fetch; hooks in `packages/app/src/features/*/hooks.ts` do.
- **Forms:** react-hook-form + `@hookform/resolvers/zod`, validated by Zod schemas from `packages/core`.
- **Platform glue:** each app passes `SpendyProvider` its Supabase client and a `signInWithGoogle` function, so shared code never imports platform SDKs.
- **Navigation:** `useAppRouter()` in `packages/app/src/lib/navigation(.web).ts` wraps Expo Router on Android and `next/navigation` on web. Solito was dropped: its native router needs `@react-navigation/native`, which Expo Router 58 no longer exposes (it bundles a deprecated internal copy).
- **API base URL:** `PlatformServices.apiUrl` points shared hooks at apps/web route handlers:
  empty on web (same origin), `EXPO_PUBLIC_API_URL` on Android. Route handlers take the Supabase
  JWT as a bearer token, so `/api` is excluded from `src/proxy.ts`.
- **Platform files:** `foo.web.ts(x)` beside `foo.ts(x)` in shared packages. Webpack resolves `.web.*` first; Metro and TypeScript use the base file.
- **Tabs (decided 2026-10-25, with F4; final set decided 2026-10-25):** the signed-in area has bottom tabs Home (`/`) · Activity (`/activity`) · (+) · Budgets (`/budgets`) · Money (`/money`). The center + is not a tab: it pushes quick add (`/add`, a modal on Android). Money holds accounts, net worth and crypto, and loans join it (receivables/payables are part of net worth, F6). Reports (F23, F24, F26) are the Budgets tab's second view behind a `Budgets | Reports` switch (`/budgets?view=reports`, decided 2026-11-04); Home's month tile opens them there, and budget vs actual (F25) is the Budgets view itself; Settings (also categories, recurring, contacts, export, app lock) opens from the top-bar avatar. Both apps render the shared `AppTabBar`: Android through `Tabs` from `expo-router/js-tabs` (`tabBar` prop), web through the `(app)/(tabs)/layout.tsx` route group. Stack screens (add/detail/edit/settings) live outside the tabs group and have no tab bar.
- **Top bar:** tab roots use `AppTopBar` (title, or greeting + date on Home; screen action; avatar → Settings; sync status on Android once F12 lands). Activity, Budgets and reports add the month switcher, backed by one `useSelectedMonth()` shared across tabs. Stack screens use `ScreenHeader` (back + title + action). Web keeps the phone-width column with bottom tabs at every screen size.
- **Icons:** lucide by name (`Icon` in `packages/ui`): `lucide-react-native` on Android, `lucide-react` (DOM SVG) on web via `icon.web.tsx`. Account icons are stored by lucide name, so names in `ICON_NAMES` must never be renamed.

## Auth and devices

- Email/password + Google sign-in (Supabase Auth).
- Email verification and password reset use typed 6-digit codes (`verifyOtp`), not links, so there's no deep-link setup. Email must be verified before use.
- Routing comes from one status (`useAuthStatus`: signedOut, onboarding, ready). Web guards route groups with `<AuthGate>`, and `src/proxy.ts` refreshes the session cookie and redirects signed-in/out users on the server. Android uses `Stack.Protected`.
- Sessions: web keeps them in `@supabase/ssr` cookies. Android stores them AES-GCM encrypted (`expo-crypto`) in `expo-sqlite/kv-store`, with the key in `expo-secure-store`.
- Google: web uses the OAuth redirect to `/auth/callback` (PKCE). Android uses the native picker (`@react-native-google-signin/google-signin`, no Firebase, so no config plugin) and then `signInWithIdToken`.
- Signed-out flow: Welcome → Get started (name, theme, display currency, cloud AI; kept as a device draft) → Sign up → verify code → first account. Users who sign in without the draft (e.g. Google from Sign in) answer every step after sign-in. Everything is saved atomically by the `complete_onboarding` RPC, then the draft is cleared.
- App lock (F2): biometrics/PIN. A forgotten PIN means signing out and logging in again with the password.
- Push: Expo Push (FCM) on Android, plus Web Push for the PWA.
- Voice input for F11 is MVP (on-device speech-to-text).
- Phone contact import (F27) is Android only; web adds contacts manually.
- OTA updates (Android): **EAS Update** (`expo-updates`) with `runtimeVersion: { policy: "appVersion" }` and per-profile channels (`development`, `preview`, `production`). Updates download in the background on launch/foreground, and an in-app banner prompts to restart once ready. Bump `apps/mobile/app.json` `version` whenever native modules/config change.

## Known constraints

- **Turbopack in `dev`, Webpack in `build`** for `apps/web`: Turbopack in Next 16.4 doesn't apply `resolveExtensions` inside `node_modules` (e.g. `react-native-safe-area-context`), so `dev` uses Turbopack with `react-native-safe-area-context` aliased to `apps/web/src/lib/safe-area-context.tsx`, while `build` stays on `--webpack`. Revisit on Next upgrades.
- NativeWind's Tailwind CLI uses postcss-import, which can't resolve package `exports`, so `apps/mobile/src/global.css` imports the shared tokens by relative path.
- Next.js reads `jsxImportSource` from the app's own tsconfig only (not `extends`), so `apps/web/tsconfig.json` sets it explicitly.
